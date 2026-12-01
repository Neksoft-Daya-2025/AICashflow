import json
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path

from cryptography.fernet import Fernet
from ai_cashflow.integrations import AmazonSourceRegistry
from ai_cashflow.api.routes import get_amazon_source_registry
from security_helpers import create_test_app, test_client, proxy_headers, machine_headers


class StatementSnapshotTests(unittest.TestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.addCleanup(self.directory.cleanup)
        root = Path(self.directory.name)
        self.registry = AmazonSourceRegistry(root / 'operations.db', Fernet.generate_key().decode())
        self.source = self.registry.upsert({'name':'CA seller','client_id':'id','client_secret':'secret','refresh_token':'token'})
        with self.registry._connect() as connection:
            connection.execute('UPDATE amazon_sources SET seller_id=?,marketplaces_json=? WHERE id=?',
                               ('seller-ca',json.dumps([{'id':'ca','currency':'CAD'}]),self.source['id']))
        self.payload = dict(source_id=self.source['id'],seller_id='seller-ca',seller_display_name='CA seller',
                            marketplace_id='ca',currency='CAD',observed_at=datetime.now(timezone.utc).isoformat(),
                            standard_orders='8265.88',deferred_transactions='47949.30',all_accounts='56215.18',funds_available='6988.77',
                            capture_method='BROWSER_CAPTURE')

    def test_rejects_invalid_identity_currency_time_and_money(self):
        for changed in ({'seller_id':'different'},{'marketplace_id':'us'},{'currency':'USD'},
                        {'observed_at':'2026-10-09T12:00:00'},
                        {'observed_at':(datetime.now(timezone.utc)+timedelta(hours=1)).isoformat()},
                        {'deferred_transactions':'NaN'},{'all_accounts':'1.00'},{'funds_available':'0.001'}):
            with self.subTest(changed=changed), self.assertRaises(ValueError):
                self.registry.create_seller_central_statement_snapshot(self.payload | changed,'operator')

    def test_seller_identity_change_does_not_reuse_previous_statement(self):
        saved = self.registry.create_seller_central_statement_snapshot(self.payload,'operator')
        self.assertEqual(saved['funds_available'],'6988.77')
        with self.registry._connect() as connection:
            connection.execute('UPDATE amazon_sources SET seller_id=? WHERE id=?',('new-seller',self.source['id']))
        self.assertIsNone(self.registry.latest_seller_central_statement_snapshot(self.source['id'],'ca','CAD'))

    def test_scheduled_transfer_round_trip_and_validation(self):
        values = self.payload | {'scheduled_transfer_amount':'6580.57','scheduled_transfer_date':'2026-10-26'}
        saved = self.registry.create_seller_central_statement_snapshot(values,'operator')
        self.assertEqual(saved['scheduled_transfer_date'],'2026-10-26')
        self.assertEqual(saved['scheduled_transfer_amount'],'6580.57')
        for changed in ({'scheduled_transfer_date':'2026-02-30'}, {'scheduled_transfer_date':None},
                        {'scheduled_transfer_amount':None}, {'scheduled_transfer_amount':'-1.00'}):
            with self.subTest(changed=changed), self.assertRaises(ValueError):
                self.registry.create_seller_central_statement_snapshot(values | changed,'operator')

    def test_api_requires_administrator_or_existing_machine_auth(self):
        self.payload.update(scheduled_transfer_amount='6580.57',scheduled_transfer_date='2026-10-26')
        app = create_test_app(Path(self.directory.name))
        app.dependency_overrides[get_amazon_source_registry] = lambda:self.registry
        client = test_client(app,authenticated=False)
        url = '/admin/seller-central/statement-snapshots'
        self.assertEqual(client.post(url,json=self.payload).status_code,401)
        self.assertEqual(client.post(url,json=self.payload,headers=proxy_headers('viewer')).status_code,403)
        for headers in (proxy_headers('admin'),machine_headers()):
            response = client.post(url,json=self.payload,headers=headers)
            self.assertEqual(response.status_code,200,response.text)
            self.assertEqual(response.json()['deferred_transactions'],'47949.30')
            self.assertEqual(response.json()['scheduled_transfer_date'],'2026-10-26')
        response = client.get('/phase0/seller-central/statement-snapshots/latest',params={
            'source_id':self.source['id'],'marketplace_id':'ca','currency':'CAD'},headers=proxy_headers())
        self.assertEqual(response.status_code,200,response.text)
        self.assertEqual(response.json()['snapshot']['funds_available'],'6988.77')


if __name__ == '__main__':
    unittest.main()
