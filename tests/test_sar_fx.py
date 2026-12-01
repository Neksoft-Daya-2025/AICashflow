import unittest
from datetime import datetime,timezone
from decimal import Decimal
from ai_cashflow.fx_rates import build_fx_dataset
from ai_cashflow.marketplace_ar import approved_marketplace_ar_fx
import tempfile
from pathlib import Path
from datetime import date

class SaudiFxTests(unittest.TestCase):
    def test_sar_table_does_not_break_other_marketplace_rates(self):
        with tempfile.TemporaryDirectory() as directory:
            path=Path(directory)/'fx.csv'
            path.write_text('rate_date,currency,usd_rate,rate_source\n2026-11-30,USD,1,Fixed USD\n2026-11-30,SAR,'+str(Decimal('1')/Decimal('3.75'))+',SAMA official SAR/USD peg\n')
            self.assertEqual(approved_marketplace_ar_fx(path,date(2026,11,30),'USD')[1],Decimal('1'))
            self.assertEqual(approved_marketplace_ar_fx(path,date(2026,11,30),'SAR')[1],Decimal('1')/Decimal('3.75'))
    def test_sar_uses_sama_fixed_peg_with_source(self):
        xml=b"<Envelope><Cube><Cube time='2026-11-30'><Cube currency='USD' rate='1.2'/><Cube currency='CAD' rate='1.6'/></Cube></Cube></Envelope>"
        dataset=build_fx_dataset(xml,"<table><tr><td>US Dollar</td><td>3.6725</td></tr></table>",{'USD','CAD','SAR'},datetime(2026,11,30,tzinfo=timezone.utc),7)
        self.assertEqual(dataset.rates['SAR'],Decimal('1')/Decimal('3.75'))
        self.assertIn('SAMA',dataset.sources['SAR'])
        self.assertEqual(dataset.rates['CAD'],Decimal('1.2')/Decimal('1.6'))

if __name__=='__main__':unittest.main()
