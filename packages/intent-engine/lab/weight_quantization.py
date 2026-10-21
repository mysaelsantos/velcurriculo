"""8-bit weight-only MatMul, quantized Gather; float32 activations for CPU/WASM.
Column-wise scales preserve each output feature. No customer data or retraining.
"""
import argparse
import numpy as np
import onnx
from onnx import numpy_helper,helper,TensorProto
from onnxruntime.quantization import quantize_dynamic,QuantType
from prepare import LAB

def quantize(size=32768):
    root=LAB/f'candidate-{size}/onnx'
    quantize_file(root/'model.onnx',root/'model_quantized_weights.onnx')

def quantize_file(source,target):
    temporary=target.with_name(target.stem+'_gather.onnx')
    quantize_dynamic(str(source),str(temporary),weight_type=QuantType.QUInt8,op_types_to_quantize=['Gather'])
    graph=onnx.load(temporary)
    names={node.input[1] for node in graph.graph.node if node.op_type=='MatMul' and len(node.input)>1}
    initializers=[];dequantizers=[];count=0
    for weight in graph.graph.initializer:
        if weight.name not in names or weight.data_type!=TensorProto.FLOAT or len(weight.dims)!=2:
            initializers.append(weight);continue
        values=numpy_helper.to_array(weight)
        low=np.minimum(values.min(axis=0),0);high=np.maximum(values.max(axis=0),0)
        scale=((high-low)/255).astype(np.float32);scale[scale==0]=1
        zero=np.clip(np.rint(-low/scale),0,255).astype(np.uint8)
        quantized=np.clip(np.rint(values/scale)+zero,0,255).astype(np.uint8)
        prefix=weight.name+'_weight_only_'
        for name,data in [('q8',quantized),('scale',scale),('zero',zero)]:initializers.append(numpy_helper.from_array(data,prefix+name))
        dequantizers.append(helper.make_node('DequantizeLinear',[prefix+'q8',prefix+'scale',prefix+'zero'],[weight.name],name=prefix+'dequantize',axis=1));count+=1
    del graph.graph.initializer[:];graph.graph.initializer.extend(initializers)
    original=list(graph.graph.node);del graph.graph.node[:];graph.graph.node.extend(dequantizers+original)
    onnx.checker.check_model(graph)
    onnx.save(graph,target)
    print('Weight-only uint8 matrices:',count,'bytes:',target.stat().st_size,flush=True)

if __name__=='__main__':
    parser=argparse.ArgumentParser();parser.add_argument('--size',type=int,default=32768);args=parser.parse_args();quantize(args.size)
