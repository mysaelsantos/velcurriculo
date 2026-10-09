"""Make dynamic activation rounding explicit and portable across CPU/WASM.
ONNX DynamicQuantizeLinear semantics: round-to-even, saturate, uint8.
Weights remain the same 8-bit tensors. No training or accuracy threshold changes.
"""
import argparse
import numpy as np
import onnx
from onnx import helper, numpy_helper, TensorProto
from prepare import LAB

def rewrite(source, target):
    graph = onnx.load(source)
    nodes=[]; count=0
    for node in graph.graph.node:
        if node.op_type!='DynamicQuantizeLinear': nodes.append(node);continue
        prefix=f'portable_dq_{count}_';count+=1
        x=node.input[0];y,scale,zero=node.output
        for name,value in [('zero',0),('one',1),('range',255)]:
            graph.graph.initializer.append(numpy_helper.from_array(np.array(value,dtype=np.float32),prefix+name))
        def add(op,inputs,out,**attributes):
            nodes.append(helper.make_node(op,inputs,[out],name=prefix+out,**attributes));return out
        low=add('ReduceMin',[x],prefix+'low',keepdims=0)
        high=add('ReduceMax',[x],prefix+'high',keepdims=0)
        minimum=add('Min',[low,prefix+'zero'],prefix+'minimum')
        maximum=add('Max',[high,prefix+'zero'],prefix+'maximum')
        width=add('Sub',[maximum,minimum],prefix+'width')
        calculated=add('Div',[width,prefix+'range'],prefix+'calculated')
        empty=add('Equal',[width,prefix+'zero'],prefix+'empty')
        add('Where',[empty,prefix+'one',calculated],scale)
        negative=add('Neg',[minimum],prefix+'negative')
        offset=add('Div',[negative,scale],prefix+'offset')
        offset=add('Round',[offset],prefix+'offset_rounded')
        offset=add('Clip',[offset,prefix+'zero',prefix+'range'],prefix+'offset_clipped')
        add('Cast',[offset],zero,to=TensorProto.UINT8)
        scaled=add('Div',[x,scale],prefix+'scaled')
        rounded=add('Round',[scaled],prefix+'rounded')
        shifted=add('Add',[rounded,offset],prefix+'shifted')
        clipped=add('Clip',[shifted,prefix+'zero',prefix+'range'],prefix+'clipped')
        add('Cast',[clipped],y,to=TensorProto.UINT8)
    del graph.graph.node[:];graph.graph.node.extend(nodes)
    onnx.checker.check_model(graph);onnx.save(graph,target)
    print('Explicit round-to-even quantizers:',count,'->',target,flush=True)

if __name__=='__main__':
    parser=argparse.ArgumentParser();parser.add_argument('--size',type=int,default=32768);args=parser.parse_args()
    root=LAB/f'candidate-{args.size}/onnx'
    rewrite(root/'model_quantized.onnx',root/'model_quantized_portable.onnx')
