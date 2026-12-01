import tempfile,json,unittest
from pathlib import Path
from datetime import datetime,timezone
from cryptography.fernet import Fernet
from ai_cashflow.integrations import AmazonSourceRegistry

class InvoiceSnapshotTests(unittest.TestCase):
    def test_invoiced_orders_round_trip_and_total_validation(self):
        with tempfile.TemporaryDirectory() as directory:
            reg=AmazonSourceRegistry(Path(directory)/'test.sqlite3',Fernet.generate_key().decode())
            source=reg.upsert({'name':'Test US'})
            with reg._connect() as db:
                db.execute('UPDATE amazon_sources SET seller_id=?,marketplaces_json=? WHERE id=?',('test-seller',json.dumps([{'id':'us','currency':'USD'}]),source['id']))
            values={'source_id':source['id'],'seller_id':'test-seller','seller_display_name':'Test US','marketplace_id':'us','currency':'USD','observed_at':datetime.now(timezone.utc).isoformat(),'standard_orders':'7851.30','invoiced_orders':'180.27','deferred_transactions':'10428.34','all_accounts':'18459.91','funds_available':'8031.57'}
            result=reg.create_seller_central_statement_snapshot(values,'test')
            self.assertEqual(result['invoiced_orders'],'180.27')
            self.assertEqual(reg.latest_seller_central_statement_snapshot(source['id'],'us','USD')['all_accounts'],'18459.91')
            with self.assertRaises(ValueError):reg.create_seller_central_statement_snapshot(values|{'all_accounts':'18279.64'},'test')

if __name__=='__main__':unittest.main()
