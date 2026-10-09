"""Record full release approval; experimental execution is enabled independently."""
import argparse,json
from prepare import LAB,ROOT,write
parser=argparse.ArgumentParser();parser.add_argument('--android-report',type=str,required=True);args=parser.parse_args()
manifest_path=ROOT/'public/models/vel-intent/manifest.json'
manifest=json.loads(manifest_path.read_text(encoding='utf-8'))
desktop=json.loads((LAB/'browser-model-report.json').read_text(encoding='utf-8'))
mobile=json.loads(__import__('pathlib').Path(args.android_report).read_text(encoding='utf-8'))
assert manifest.get('approvedOffline') is True
assert desktop.get('model')==manifest['model'] and desktop.get('tokenizerParityPassed') is True and not desktop.get('runtimeErrors'), 'Matching desktop report required'
assert desktop['maxDifference']<=desktop['vectorTolerance']<=0.002, 'Numerical browser parity gate failed'
assert desktop['p95']<=500 and desktop['overLimitRejected'] is True
assert desktop.get('totalMemoryMeasured') is True and desktop.get('failureRecoveryPassed') is True, 'Total memory and failure recovery validation required'
assert desktop['semanticEvaluation']['precision']>=0.99 and desktop['semanticEvaluation']['criticalErrors']==0
assert mobile.get('physicalDevice') is True and mobile.get('model')==manifest['model'], 'Physical Android report for this model required'
assert mobile.get('p95Ms',float('inf'))<=2000 and mobile.get('criticalErrors')==0
assert mobile.get('tokenizerParityPassed') is True and mobile.get('numericParityPassed') is True
assert mobile.get('totalMemoryMeasured') is True and mobile.get('failureRecoveryPassed') is True
manifest.update(approved=True,reason='Offline, desktop and physical Android gates passed',physicalAndroidValidated=True)
write(manifest_path,manifest)
print('Approved',manifest['model'],'feature flags still require explicit activation')
