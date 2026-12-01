import unittest
from datetime import timedelta
import httpx
from ai_cashflow.amazon_sp_api import AmazonSpApiClient,AmazonSpApiError
import test_phase2a1_transaction_collection as transaction_fixtures
from test_phase2a1_transaction_collection import PagedClient,transaction

class TokenClassificationTests(unittest.TestCase):
    def test_only_explicit_token_expiry_is_recoverable(self):
        for message,expected in [('Next token has expired.',True),('Invalid marketplace.',False)]:
            response=httpx.Response(400,json={'errors':[{'code':'InvalidInput','message':message}]})
            with self.assertRaises(AmazonSpApiError) as caught:
                AmazonSpApiClient._raise_for_status(response,'list finance transactions')
            self.assertEqual(caught.exception.pagination_token_expired,expected)
            self.assertNotIn(message,str(caught.exception))

class TokenRecoveryTests(unittest.TestCase):
    setUp=transaction_fixtures.Phase2A1TransactionCollectionTests.setUp
    tearDown=transaction_fixtures.Phase2A1TransactionCollectionTests.tearDown
    create_job=transaction_fixtures.Phase2A1TransactionCollectionTests.create_job
    def test_expiry_restarts_only_unpromoted_slice(self):
        completed=self.create_job(overall_end=self.start+timedelta(days=1),transaction_status='RELEASED')
        self.registry.run_transaction_backfill(completed['job_id'],PagedClient({None:{'transactions':[transaction('T0',status='RELEASED')],'next_token':None,'rate_limit':'0.5'}}),max_pages=1)
        job=self.create_job(overall_end=self.start+timedelta(days=1))
        self.registry.run_transaction_backfill(job['job_id'],PagedClient({None:{'transactions':[transaction('T1')],'next_token':'expired','rate_limit':'0.5'}}),max_pages=1)
        calls=[]
        class Client:
            def list_transactions_page(inner,marketplace_id,status,after,before,next_token=None):
                calls.append(next_token)
                if next_token:
                    error=AmazonSpApiError('Amazon could not list finance transactions (HTTP 400).')
                    error.pagination_token_expired=True
                    raise error
                return {'transactions':[transaction('T1'),transaction('T2')],'next_token':None,'rate_limit':'0.5'}
        result=self.registry.run_transaction_backfill(job['job_id'],Client(),max_pages=3)
        self.assertEqual(calls,['expired',None])
        self.assertEqual(result['status'],'completed')
        self.assertEqual(result['observations_inserted'],2)
        self.assertEqual(self.registry.transaction_visibility(self.source['id'],'CAD')['count'],3)
        self.assertEqual(self.registry.get_transaction_backfill(completed['job_id'])['status'],'completed')
