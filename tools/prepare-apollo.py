"""Pack the original Apollo parameters into an ONNX graph. CC BY-SA 4.0.
Uses the MIT-licensed graph layout and tensor conversion in Layfate/Resona.
See resona/LICENSE. This build-only tool accepts the specific pinned file below.
"""
from pathlib import Path
import hashlib
import onnx
import numpy as np
from onnx import numpy_helper, TensorProto
from resona import network
from resona.reader import load_tensors

BLOCKS = 6
N_SMALL = 79

# Mapping adapted from Resona's worker/resona_worker/models/apollo.py.
def _graph_weights(sd: dict[str, np.ndarray]) -> dict[str, np.ndarray]:
    """Arrange the checkpoint's tensors the way the graph expects them."""
    out: dict[str, np.ndarray] = {}
    for side, prefix in (("in", "BN"), ("out", "output")):
        for key, bands in (("small", range(N_SMALL)), ("last", range(N_SMALL, N_SMALL + 1))):
            out[f"{side}.{key}.norm"] = np.stack([sd[f"{prefix}.{b}.0.weight"][:, None] for b in bands])
            out[f"{side}.{key}.weight"] = np.stack([sd[f"{prefix}.{b}.1.weight"][:, :, 0] for b in bands])
            out[f"{side}.{key}.bias"] = np.stack([sd[f"{prefix}.{b}.1.bias"][:, None] for b in bands])
    for i in range(BLOCKS):
        src, dst = f"net.{i}.band_net", f"net.{i}"
        out[f"{dst}.att_norm"] = sd[f"{src}.input_norm.weight"]
        out[f"{dst}.qkv"] = sd[f"{src}.weight.weight"][:, :, 0].T
        out[f"{dst}.att_out"] = sd[f"{src}.output.weight"][:, :, 0].T
        out[f"{dst}.mlp_norm"] = sd[f"{src}.MLP.0.weight"]
        out[f"{dst}.mlp_in"] = sd[f"{src}.MLP.1.weight"][:, :, 0].T
        out[f"{dst}.mlp_out"] = sd[f"{src}.MLP_output.weight"][:, :, 0].T
        for j in range(3):
            conv, to = f"net.{i}.seq_net.blocks.{j}.conv", f"{dst}.conv.{j}"
            out[f"{to}.dw"], out[f"{to}.dw_bias"] = sd[f"{conv}.0.weight"], sd[f"{conv}.0.bias"]
            out[f"{to}.norm"] = sd[f"{conv}.1.weight"][:, None]
            out[f"{to}.up"], out[f"{to}.up_bias"] = sd[f"{conv}.2.weight"], sd[f"{conv}.2.bias"]
            out[f"{to}.down"], out[f"{to}.down_bias"] = sd[f"{conv}.4.weight"], sd[f"{conv}.4.bias"]
    return {k: np.ascontiguousarray(v, dtype=np.float32) for k, v in out.items()}



if __name__ == "__main__":
    checkpoint = Path("work/models/apollo.bin")
    expected = "99d9af7f1ff20e63c393035513a655392818d66b4d7fc23d658175c1f15e8d76"
    if hashlib.sha256(checkpoint.read_bytes()).hexdigest() != expected:
        raise ValueError("Expected JusperLee/Apollo c68bd80fdd9c0d93d2f4a833cb154624f660a561")
    network.main()
    m = onnx.load(network.OUT, load_external_data=False)
    weights = _graph_weights(load_tensors(checkpoint))
    for param in m.graph.initializer:
        if param.data_location != TensorProto.EXTERNAL:
            continue
        values = weights.pop(param.name)
        if list(values.shape) != list(param.dims):
            raise ValueError(param.name)
        param.CopyFrom(numpy_helper.from_array(values,param.name))
    assert not weights
    # ONNX's omitted defaults are rank-dependent. ORT-Web/WebGPU assumes
    # two spatial dimensions if these values are absent. The model is 1-D.
    sizes = {w.name: w.dims for w in m.graph.initializer}
    for node in m.graph.node:
        if node.op_type == "Conv":
            attrs = {k.name for k in node.attribute}
            for k, v in dict(pads=[0,0], strides=[1], dilations=[1],
                             kernel_shape=[sizes[node.input[1]][-1]]).items():
                if k not in attrs:
                    node.attribute.append(onnx.helper.make_attribute(k, v))
    m.producer_name = "Orbitone + Resona"
    m.doc_string = "Apollo, Kai Li & Yi Luo. Converted for ONNX. CC BY-SA 4.0."
    onnx.checker.check_model(m)
    onnx.save(m, "work/models/apollo.onnx")
    print("Apollo model verified.")
