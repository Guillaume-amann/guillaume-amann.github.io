#!/usr/bin/env python3
"""Turn the Quantum simulator's results into compact data for quantum.html.

Reads (never writes) the simulator's output folder and produces:
  assets/data/quantum.json         problem, run summary, top states, noise sweep
  assets/data/energy-surface.bin   QAOA energy landscape, 200x200 uint16 (little-endian)
  assets/img/tile-quantum.jpg      home-page tile rendered from the full landscape

Usage (from this site folder):
  python3 tools/build_quantum_data.py [path/to/Quantum/src/results]

Needs numpy, pandas and matplotlib.
"""

import json
import math
import re
import sys
from pathlib import Path

import numpy as np
import pandas as pd

SITE = Path(__file__).resolve().parents[1]
RESULTS = Path(sys.argv[1]) if len(sys.argv) > 1 else SITE / "AlgoTrading" / "Quantum" / "src" / "results"
OUT_DATA = SITE / "assets" / "data"
OUT_IMG = SITE / "assets" / "img"
GRID_OUT = 200  # landscape resolution shipped to the browser


def parse_run_log(text):
    """Problem definition and headline numbers from electricity_run.log."""
    def find(pattern, cast=str):
        m = re.search(pattern, text)
        if not m:
            raise SystemExit(f"Could not find {pattern!r} in electricity_run.log")
        return cast(m.group(1))

    bands = [
        {"qubit": int(q), "type": t, "start": int(s), "end": int(e), "cost": float(c)}
        for q, t, s, e, c in re.findall(r"q(\d+) = (\w+) @ h\d+\s+covers \[(\d+),(\d+)\)\s+cost ([\d.]+)", text)
    ]
    if not bands:
        raise SystemExit("No bands found in electricity_run.log")
    grid = re.search(r"(\d+)x(\d+) \(gamma,alpha\) grid", text)
    return {
        "qubits": find(r"Qubits \|P\| = (\d+)", int),
        "demand": [int(x) for x in find(r"Demand d_t = \[([\d,\s]+)\]").split(",")],
        "lambdaCov": find(r"lambda_cov = ([\d.]+)", float),
        "budget": find(r"B_max = ([\d.]+)", float),
        "lambdaBud": find(r"lambda_bud = ([\d.]+)", float),
        "isingScale": find(r"normalised by scale = ([\d.]+)", float),
        "bands": bands,
        "ranks": find(r"on (\d+) rank\(s\)", int),
        "grid": [int(grid.group(1)), int(grid.group(2))],
        "bestGamma": find(r"Best gamma: ([\d.]+)", float),
        "bestAlpha": find(r"Best alpha: ([\d.]+)", float),
        "minEnergy": find(r"Minimum <H_C> \(normalised units\): (-?[\d.]+)", float),
        "optimumState": find(r"argmin = (\|[01]+>)"),
        "optimumCost": find(r"argmin = \|[01]+>\s+Ising E = -?[\d.]+\s+cost = ([\d.]+)", float),
        "shots": find(r"\(\d+/(\d+) shots\)", int),
        "gridSeconds": find(r"Grid search time: ([\d.]+) s", float),
        "totalSeconds": find(r"Total time: ([\d.]+) s", float),
    }


def decode(state, problem):
    """Bitstring |q0 q1 ... q(n-1)> (big-endian) -> chosen bands, cost, hourly coverage."""
    bits = state.strip("|>")
    chosen = [b for b, bit in zip(problem["bands"], bits) if bit == "1"]
    hours = len(problem["demand"])
    coverage = [sum(1 for b in chosen if b["start"] <= t < b["end"]) for t in range(hours)]
    cost = sum(b["cost"] for b in chosen)
    return {
        "cost": cost,
        "coverage": coverage,
        "feasible": all(c >= d for c, d in zip(coverage, problem["demand"])),
        "withinBudget": cost <= problem["budget"],
    }


def histogram(path):
    df = pd.read_csv(path)
    total = df["count"].sum()
    return dict(zip(df["state"], df["count"] / total)), int(total)


def main():
    problem = parse_run_log((RESULTS / "electricity_run.log").read_text())
    noise_log = (RESULTS / "electricity_noise_run.log").read_text()
    noisy_p = float(re.search(r"noiseless vs p=([\d.]+)", noise_log).group(1))

    ideal, ideal_shots = histogram(RESULTS / "electricity_noiseless_hist.csv")
    noisy, noisy_shots = histogram(RESULTS / "electricity_noisy_hist.csv")

    # The most-sampled answers (ideal run), always including the optimum.
    top = sorted(ideal, key=ideal.get, reverse=True)[:6]
    if problem["optimumState"] not in top:
        top.append(problem["optimumState"])
    states = [{"state": s, "ideal": ideal.get(s, 0.0), "noisy": noisy.get(s, 0.0), **decode(s, problem)} for s in top]

    sweep = pd.read_csv(RESULTS / "electricity_noise_sweep.csv").sort_values("noise_p")
    sweep["noise_p"] = sweep["noise_p"].round(6)
    first_drift = sweep[sweep["top_cost"] != problem["optimumCost"]]["noise_p"]

    # Energy landscape: place each (gamma, alpha) on the full grid, then subsample.
    surf = pd.read_csv(RESULTS / "energy_surface.csv")
    n = int(round(math.sqrt(len(surf))))
    span = float(surf["gamma"].max())
    step = span / (n - 1)
    full = np.full((n, n), np.nan)
    gi = np.rint(surf["gamma"].to_numpy() / step).astype(int)
    ai = np.rint(surf["alpha"].to_numpy() / step).astype(int)
    full[ai, gi] = surf["energy"].to_numpy()  # rows = alpha, columns = gamma
    if np.isnan(full).any():
        raise SystemExit("energy_surface.csv does not fill a square grid")
    lo, hi = float(full.min()), float(full.max())
    idx = np.rint(np.linspace(0, n - 1, GRID_OUT)).astype(int)
    small = full[np.ix_(idx, idx)]
    quant = np.rint((small - lo) / (hi - lo) * 65535).astype("<u2")
    OUT_DATA.mkdir(parents=True, exist_ok=True)
    (OUT_DATA / "energy-surface.bin").write_bytes(quant.tobytes())

    data = {
        "source": "AlgoTrading/Quantum/src/results — generated by tools/build_quantum_data.py",
        "problem": {k: problem[k] for k in ("qubits", "demand", "budget", "lambdaCov", "lambdaBud", "isingScale", "bands")},
        "run": {
            **{k: problem[k] for k in ("ranks", "grid", "bestGamma", "bestAlpha", "minEnergy", "optimumState", "optimumCost", "shots", "gridSeconds", "totalSeconds")},
            "optimum": decode(problem["optimumState"], problem),
            "idealShots": ideal_shots,
            "noisyShots": noisy_shots,
            "noisyP": noisy_p,
            "uniform": 1 / 2 ** problem["qubits"],
        },
        "states": states,
        "sweep": {
            "p": sweep["noise_p"].tolist(),
            "energy": sweep["energy"].round(5).tolist(),
            "purity": sweep["purity"].round(5).tolist(),
            "fidelity": sweep["fidelity"].round(5).tolist(),
            "entropy": sweep["entropy"].clip(lower=0).round(4).tolist(),
            "topCost": sweep["top_cost"].tolist(),
            "firstDriftP": float(first_drift.min()) if len(first_drift) else None,
        },
        "surface": {
            "file": "energy-surface.bin",
            "size": GRID_OUT,
            "fullSize": n,
            "span": span,
            "min": lo,
            "max": hi,
            "layout": "uint16 little-endian, row-major; row = alpha index, column = gamma index",
        },
    }
    (OUT_DATA / "quantum.json").write_text(json.dumps(data, separators=(",", ":")))

    render_tile(full)
    print(f"wrote {OUT_DATA / 'quantum.json'}, {OUT_DATA / 'energy-surface.bin'} ({GRID_OUT}x{GRID_OUT}), {OUT_IMG / 'tile-quantum.jpg'}")


def render_tile(full):
    """Full-resolution landscape as a borderless image for the home-page tile."""
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    from matplotlib.colors import LinearSegmentedColormap

    cmap = LinearSegmentedColormap.from_list("brand", ["#000c47", "#011893", "#1f4fe0", "#84b9f3", "#eef4ff"])
    fig = plt.figure(figsize=(16, 10), dpi=100)
    ax = fig.add_axes([0, 0, 1, 1])
    ax.imshow(full, origin="lower", cmap=cmap, aspect="auto", interpolation="bicubic")
    ax.set_axis_off()
    OUT_IMG.mkdir(parents=True, exist_ok=True)
    fig.savefig(OUT_IMG / "tile-quantum.jpg", dpi=100, pil_kwargs={"quality": 82})
    plt.close(fig)


if __name__ == "__main__":
    main()
