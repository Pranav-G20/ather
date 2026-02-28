import numpy as np
import matplotlib.pyplot as plt
from datetime import datetime, timedelta
import os

def generate_water_simulation():
    """
    Generates a MATLAB-style scientific plot simulating a smart water grid.
    Visualizes normal diurnal flow, a pipe burst anomaly, and the 
    AI intervention/shut-off mechanism.
    """
    # 1. Setup Time Series (7 Days, 15-minute intervals)
    days = 7
    intervals_per_day = 24 * 4
    total_intervals = days * intervals_per_day
    
    t = np.linspace(0, days, total_intervals)
    
    # 2. Build Base Model (Normal Diurnal Pattern)
    # Combination of sine waves to simulate morning and evening peaks
    baseline = 100 # base flow in GPM
    morning_peak = 150 * np.exp(-0.5 * ((t % 1 - 0.3) / 0.05)**2)
    evening_peak = 120 * np.exp(-0.5 * ((t % 1 - 0.75) / 0.08)**2)
    
    # Add noise
    noise = np.random.normal(0, 10, total_intervals)
    normal_flow = baseline + morning_peak + evening_peak + noise
    normal_flow = np.maximum(normal_flow, 50) # Floor at 50 GPM
    
    # 3. Inject Anomaly (Major Pipe Burst)
    # Burst happens exactly on Day 4.5
    burst_start_idx = int(4.5 * intervals_per_day)
    burst_magnitude = 800 # Massive spike in GPM
    
    # Unmanaged Flow (What happens without AI)
    unmanaged_flow = np.copy(normal_flow)
    unmanaged_flow[burst_start_idx:] += burst_magnitude
    
    # 4. Simulate AI Intervention (The "After AI" Curve)
    # AI detects the anomaly within 3 intervals (45 minutes) and isolates the zone
    ai_flow = np.copy(normal_flow)
    
    detection_delay = 3
    shutoff_duration = 10 # Linear taper as valves close
    
    # Phase 1: The burst happens, AI is validating (45 mins of full leak)
    ai_flow[burst_start_idx:burst_start_idx+detection_delay] += burst_magnitude
    
    # Phase 2: AI triggers shutoff, flow drops safely back to baseline
    for i in range(shutoff_duration):
        idx = burst_start_idx + detection_delay + i
        if idx < total_intervals:
            taper_factor = 1.0 - (i / shutoff_duration)
            ai_flow[idx] += (burst_magnitude * taper_factor)
            
    # Phase 3: Rerouted/System normalizes (AI has isolated the burst)
    # Flow returns roughly to normal, maybe slightly lower due to isolated zone
    ai_flow[burst_start_idx+detection_delay+shutoff_duration:] = normal_flow[burst_start_idx+detection_delay+shutoff_duration:] * 0.95

    # 5. Render MATLAB-style Scientific Plot
    plt.style.use('seaborn-v0_8-whitegrid')
    fig, ax = plt.subplots(figsize=(12, 6), dpi=150)
    
    # Plot curves
    ax.plot(t, normal_flow, label='Historical Baseline', color='#2ca02c', linestyle=':', alpha=0.7, linewidth=1.5)
    ax.plot(t, unmanaged_flow, label='Unmanaged Burst (Status Quo)', color='#d62728', linestyle='--', linewidth=2.0)
    ax.plot(t, ai_flow, label='AI-Optimized Flow (Auto-Isolated)', color='#1f77b4', linewidth=2.5)
    
    # Highlight the Anomaly Region
    ax.axvspan(4.48, 4.60, color='#ff9896', alpha=0.3, label='AI Detection Window')
    
    # Annotations & Markers
    ax.plot(4.5, unmanaged_flow[burst_start_idx], 'ro', markersize=8)
    ax.annotate('Pipe Burst Event', xy=(4.5, unmanaged_flow[burst_start_idx]), 
                xytext=(4.0, 1000),
                arrowprops={'facecolor': 'black', 'shrink': 0.05, 'width': 1.5, 'headwidth': 8},
                fontsize=12, fontweight='bold')
                
    ai_recovery_idx = burst_start_idx + detection_delay + shutoff_duration
    ax.plot(t[ai_recovery_idx], ai_flow[ai_recovery_idx], 'bo', markersize=8)
    ax.annotate('AI Auto-Shutoff Complete\n(Water Saved)', xy=(t[ai_recovery_idx], ai_flow[ai_recovery_idx]), 
                xytext=(5.0, 400),
                arrowprops={'facecolor': 'blue', 'shrink': 0.05, 'width': 1.5, 'headwidth': 8},
                fontsize=11, color='#1f77b4', fontweight='bold')

    # Calculate Savings
    wasted_gallons = np.sum(unmanaged_flow[burst_start_idx:] - normal_flow[burst_start_idx:]) * 15 # 15 mins per interval
    saved_gallons = wasted_gallons - np.sum(ai_flow[burst_start_idx:] - normal_flow[burst_start_idx:]) * 15
    
    # Titles and Labels (MATLAB style)
    ax.set_title('Water Intelligence Engine: Autonomous Burst Isolation Simulation', fontsize=16, fontweight='bold', pad=20)
    ax.set_xlabel('Time (Days)', fontsize=14)
    ax.set_ylabel('Flow Rate (Gallons Per Minute)', fontsize=14)
    ax.set_xlim(0, 7)
    ax.set_ylim(0, 1200)
    
    # Add a text box with scientific metrics
    textstr = '\n'.join((
        r'$\bf{Simulation\ Metrics}$',
        r'Burst Magnitude: 800 GPM',
        r'AI Reaction Time: 45 mis',
        r'$\bf{Water\ Wasted:\ %.0f\ Gal}$' % (wasted_gallons,),
        r'$\bf{Water\ Saved\ by\ AI:\ %.0f\ Gal}$' % (saved_gallons,)
    ))
    props = {'boxstyle': 'round', 'facecolor': 'white', 'alpha': 0.9, 'edgecolor': 'gray'}
    ax.text(0.02, 0.95, textstr, transform=ax.transAxes, fontsize=11,
            verticalalignment='top', bbox=props)

    # Grid and Legend
    ax.grid(True, which='both', linestyle='--', alpha=0.6)
    ax.legend(loc='center left', bbox_to_anchor=(1, 0.5), fontsize=12)
    
    plt.tight_layout()
    
    # Save Output
    output_dir = os.path.join(os.path.dirname(__file__), "..", "..", "frontend", "assets")
    os.makedirs(output_dir, exist_ok=True)
    out_path = os.path.join(output_dir, "water_simulation_plot.png")
    
    plt.savefig(out_path, dpi=300, bbox_inches='tight')
    print(f"Simulation Rendered and Saved: {out_path}")
    
    return out_path

if __name__ == "__main__":
    generate_water_simulation()
