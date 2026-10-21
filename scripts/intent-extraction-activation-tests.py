"""Read-only fault injection: activation cannot recycle stale validation reports."""
import json,runpy,sys
from pathlib import Path
from unittest.mock import patch

original_read=Path.read_text
target='packages/intent-engine/lab/activate_extraction_v2.py'
def run(change=None):
    def read(path,*args,**kwargs):
        text=original_read(path,*args,**kwargs)
        if path.name=='execution-report.json' and change:
            data=json.loads(text);change(data);return json.dumps(data)
        return text
    with patch.object(Path,'read_text',read),patch.object(sys,'argv',[target,'--check']),patch.object(Path,'write_text',side_effect=AssertionError('Read-only validation wrote a file')),patch.object(Path,'write_bytes',side_effect=AssertionError('Read-only validation wrote a file')):
        try:runpy.run_path(target,run_name='__main__')
        except SystemExit as e:assert e.code==0

run()
changes=[
    lambda d:d.pop('evidence'),
    lambda d:d['evidence']['implementationSha256'].update({'services/velIntentEngine.ts':'0'*64}),
    lambda d:d['evidence'].update({'headSha256':'0'*64}),
    lambda d:d['evidence'].update({'predictionsSha256':'0'*64}),
    lambda d:d['evidence'].update({'threshold':.99}),
]
for change in changes:
    try:run(change)
    except (AssertionError,KeyError):pass
    else:raise AssertionError('Activation accepted stale or mismatched evidence')
print('PASS active evidence and 5 stale/mismatched report rejections; no files changed')
