"""
Module for simulating waste collection route dispatch.
Compares static traversal vs AI-driven selective traversal.
"""
import os
import numpy as np
import matplotlib.pyplot as plt

def generate_route_simulation():
    """
    Simulates a spatial pickup route over a campus grid.
    Compares a static traversal (visiting every bin) vs an AI-driven selective traversal.
    """
    plt.style.use('seaborn-v0_8-whitegrid')
    fig, (ax1, ax2) = plt.subplots(1, 2, figsize=(15, 7), dpi=150)

    # 1. Generate Bin Locations (15 locations in a 10x10km area)
    np.random.seed(42)
    num_bins = 15
    bin_coords = np.random.rand(num_bins, 2) * 10

    # 2. Simulate Fill Levels
    # Only 5 bins are full enough for pickup
    fill_levels = np.random.randint(20, 100, num_bins)
    alert_indices = np.where(fill_levels >= 80)[0]

    # Starting Hub location
    hub = np.array([5, 5])

    # ---------------------------------------------------------
    # Route A: Static Traversal (Visit all 1-15 in sequence)
    # ---------------------------------------------------------
    static_route = np.vstack([hub, bin_coords, hub])
    static_dist = 0
    for i in range(len(static_route)-1):
        static_dist += np.linalg.norm(static_route[i] - static_route[i+1])

    ax1.scatter(bin_coords[:, 0], bin_coords[:, 1], c='gray', s=100, alpha=0.5, label='Bins')
    ax1.scatter(hub[0], hub[1], c='black', marker='s', s=200, label='Hub')
    ax1.plot(static_route[:, 0], static_route[:, 1], color='#d62728', alpha=0.7, linewidth=2,
             linestyle='--', label='Static Path')

    for i in range(num_bins):
        ax1.annotate(f"Bin {i}", (bin_coords[i, 0]+0.2, bin_coords[i, 1]+0.2), fontsize=8)

    ax1.set_title(f'Static Fleet Sweep (No AI)\nDistance: {static_dist:.1f} km',
                  fontsize=12, fontweight='bold')
    ax1.legend(loc='upper right')

    # ---------------------------------------------------------
    # Route B: AI-Driven Selective Traversal (Only Alert Bins)
    # ---------------------------------------------------------
    alert_coords = bin_coords[alert_indices]

    # Simple nearest neighbor heuristic for Route B
    current_pos = hub
    ai_route_coords = [hub]
    remaining = list(alert_coords)

    while remaining:
        # Find closest alert bin
        dists = [np.linalg.norm(current_pos - r) for r in remaining]
        closest_idx = np.argmin(dists)
        current_pos = remaining.pop(closest_idx)
        ai_route_coords.append(current_pos)

    ai_route_coords.append(hub)
    ai_route = np.array(ai_route_coords)

    ai_dist = 0
    for i in range(len(ai_route)-1):
        ai_dist += np.linalg.norm(ai_route[i] - ai_route[i+1])

    # Plotting
    ax2.scatter(bin_coords[:, 0], bin_coords[:, 1], c='gray', s=100, alpha=0.2)
    # Highlight alert bins
    ax2.scatter(alert_coords[:, 0], alert_coords[:, 1], c='#d62728', s=150,
                edgecolors='black', label='Alert Bins (>80%)')
    ax2.scatter(hub[0], hub[1], c='black', marker='s', s=200, label='Hub')
    ax2.plot(ai_route[:, 0], ai_route[:, 1], color='#2ca02c', linewidth=3, label='Optimized Path')

    for idx in alert_indices:
        ax2.annotate("PICKUP", (bin_coords[idx, 0]+0.2, bin_coords[idx, 1]+0.3),
                     fontsize=10, color='red', fontweight='bold')

    ax2.set_title(f'AI Dispatch (Waste Segregation Context)\nDistance: {ai_dist:.1f} km',
                  fontsize=12, fontweight='bold')
    ax2.legend(loc='upper right')

    # Financial Impact Box
    savings_pct = (1 - ai_dist/static_dist) * 100
    textstr = '\n'.join((
        r'$\bf{Spatial\ Routing\ Efficiency}$',
        f'Distance Saved: {static_dist - ai_dist:.1f} km',
        f'Fuel Consumption Reduction: {savings_pct:.1f}%',
        r'$\bf{Verdict:\ Optimized\ Routing\ Successful}$'
    ))
    props = {'boxstyle': 'round', 'facecolor': 'white', 'alpha': 0.9, 'edgecolor': 'gray'}
    fig.text(0.5, 0.05, textstr, ha='center', fontsize=12, bbox=props)

    plt.tight_layout(rect=[0, 0.1, 1, 1])

    # Save
    output_dir = os.path.join(os.path.dirname(__file__), "..", "..", "frontend", "assets")
    os.makedirs(output_dir, exist_ok=True)
    out_path = os.path.join(output_dir, "waste_route_map.png")

    plt.savefig(out_path, dpi=300, bbox_inches='tight')
    print(f"Route Simulation Saved: {out_path}")

    return out_path

if __name__ == "__main__":
    generate_route_simulation()

