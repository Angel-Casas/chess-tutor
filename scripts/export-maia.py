"""
Exports the official Maia-2 rapid model (CSSLab, MIT licence) to ONNX for the browser.

Dev-time only; the app never runs Python. Reproduce with Python 3.10-3.12:
    python -m venv .venv-maia && .venv-maia/bin/pip install "maia2==0.11.0" onnx onnxscript onnxruntime
    .venv-maia/bin/python scripts/export-maia.py

maia2.from_pretrained downloads rapid_model.pt from the URL in the maia2 package and checks
its SHA-256. Writes:
  public/maia/maia2-rapid.onnx   model: boards[N,18,8,8] f32, elo_self[N] i64, elo_oppo[N] i64
                                 -> policy[N,1880] logits, value[N] in [-1, 1] (side to move)
  src/data/maia2-moves.json      the 1880 policy moves in model order (UCI, side to move = White)
  tests/fixtures/maia2-reference.json  PyTorch outputs for a few positions (parity tests)
"""
import json
import os
import sys

import numpy as np
import onnx
import onnxruntime as ort
import torch
from maia2 import inference, model as maia_model
from maia2.utils import get_all_possible_moves

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CACHE = os.environ.get("MAIA2_CACHE", os.path.join(ROOT, ".maia2_models"))
OUT_MODEL = os.path.join(ROOT, "public", "maia", "maia2-rapid.onnx")
OUT_MOVES = os.path.join(ROOT, "src", "data", "maia2-moves.json")
OUT_REF = os.path.join(ROOT, "tests", "fixtures", "maia2-reference.json")

REFERENCE_POSITIONS = [
    ("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1", 1100),
    ("rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1", 1500),
    ("r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3", 1900),
    ("r1bqk2r/pppp1ppp/2n2n2/2b1p3/2B1P3/2N2N2/PPPP1PPP/R1BQK2R w KQkq - 6 5", 1300),
    ("8/5k2/8/3K4/8/8/4P3/8 w - - 0 1", 1600),
    ("rnbqkb1r/ppp2ppp/4pn2/3p2B1/2PP4/2N5/PP2PPPP/R2QKBNR b KQkq - 3 4", 2100),
]


def weights_to_fp16(path):
    """Halves the download: float32 weights are stored as float16 and cast back to float32
    when the session loads (ONNX Runtime folds the casts), so all maths stays in float32."""
    from onnx import TensorProto, helper, numpy_helper

    m = onnx.load(path)
    g = m.graph
    new_inits, casts = [], []
    for init in g.initializer:
        arr = numpy_helper.to_array(init)
        if arr.dtype == np.float32 and arr.size >= 1024:
            half = numpy_helper.from_array(arr.astype(np.float16), init.name + "_fp16")
            new_inits.append(half)
            casts.append(helper.make_node("Cast", [half.name], [init.name], to=TensorProto.FLOAT, name=init.name + "_cast"))
        else:
            new_inits.append(init)
    del g.initializer[:]
    g.initializer.extend(new_inits)
    nodes = list(g.node)
    del g.node[:]
    g.node.extend(casts + nodes)
    onnx.checker.check_model(m)
    onnx.save(m, path)


class Export(torch.nn.Module):
    def __init__(self, net):
        super().__init__()
        self.net = net

    def forward(self, boards, elo_self, elo_oppo):
        policy, _side_info, value = self.net(boards, elo_self, elo_oppo)
        return policy, value


def main():
    net = maia_model.from_pretrained(type="rapid", device="cpu", save_root=CACHE).eval()
    wrapped = Export(net).eval()
    boards = torch.zeros(1, 18, 8, 8)
    elo = torch.zeros(1, dtype=torch.long)
    os.makedirs(os.path.dirname(OUT_MODEL), exist_ok=True)
    torch.onnx.export(
        wrapped,
        (boards, elo, elo),
        OUT_MODEL,
        input_names=["boards", "elo_self", "elo_oppo"],
        output_names=["policy", "value"],
        dynamic_axes={"boards": {0: "n"}, "elo_self": {0: "n"}, "elo_oppo": {0: "n"}, "policy": {0: "n"}, "value": {0: "n"}},
        opset_version=17,
        dynamo=False,
    )
    onnx.checker.check_model(OUT_MODEL)
    weights_to_fp16(OUT_MODEL)

    moves = get_all_possible_moves()
    with open(OUT_MOVES, "w") as f:
        json.dump(moves, f)

    # Parity: PyTorch reference vs ONNX Runtime, and fixtures for the JS tests.
    prepared = inference.prepare()
    all_moves_dict, elo_dict, _ = prepared
    sess = ort.InferenceSession(OUT_MODEL, providers=["CPUExecutionProvider"])
    refs = []
    worst = 0.0
    for fen, elo_val in REFERENCE_POSITIONS:
        probs, win = inference.inference_each(net, prepared, fen, elo_val, elo_val)
        board_input, es, eo, legal = inference.preprocessing(fen, elo_val, elo_val, elo_dict, all_moves_dict)
        pol, val = sess.run(None, {"boards": board_input.unsqueeze(0).numpy(), "elo_self": np.array([es], dtype=np.int64), "elo_oppo": np.array([eo], dtype=np.int64)})
        with torch.no_grad():
            tp, _, tv = net(board_input.unsqueeze(0), torch.tensor([es]), torch.tensor([eo]))
        worst = max(worst, float(np.abs(pol - tp.numpy()).max()), float(np.abs(val - tv.numpy()).max()))
        flat = board_input.flatten().numpy()
        refs.append({
            "fen": fen,
            "elo": elo_val,
            "eloCategory": int(es),
            "boardOnes": [int(i) for i in np.nonzero(flat)[0]],
            "legal": [int(i) for i in np.nonzero(legal.numpy())[0]],
            "top": list(probs.items())[:5],
            "win": win,
        })
    with open(OUT_REF, "w") as f:
        json.dump(refs, f, indent=1)
    size = os.path.getsize(OUT_MODEL) / 1e6
    print(f"wrote {OUT_MODEL} ({size:.1f} MB), {len(moves)} moves; max |onnx - torch| logit = {worst:.2e}")
    for r in refs:
        print(r["fen"].split(" ")[0][:20], r["elo"], r["top"][:3])
    if worst > 5e-2:
        sys.exit("ONNX output differs from PyTorch")


if __name__ == "__main__":
    main()
