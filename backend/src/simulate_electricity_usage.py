import numpy as np
import matplotlib.pyplot as plt
import os

def generate_electricity_simulation():
    """
    Generates a MATLAB-style scientific plot simulating electricity consumption.
    Visualizes active vs idle vs phantom loads, and a cumulative 30-day cost/savings curve.
    """
    plt.style.use('seaborn-v0_8-whitegrid')
    fig, (ax1, ax2) = plt.subplots(2, 1, figsize=(12, 10), dpi=150)
    
    # ---------------------------------------------------------
    # Subplot 1: 48-Hour Disaggregated Device Load (kW)
    # ---------------------------------------------------------
    hours = np.linspace(0, 48, 48 * 4) # 15-minute intervals over 48 hours
    
    # 1. Base Idle Load (Always on things like routers, fridges)
    idle_load = np.full_like(hours, 0.5) + np.random.normal(0, 0.02, len(hours))
    
    # 2. Active Load (HVAC, Machinery, PCs during 8 AM to 6 PM)
    active_load = np.zeros_like(hours)
    for i, h in enumerate(hours):
        h_of_day = h % 24
        if 8 <= h_of_day <= 18:
            active_load[i] = 3.5 * np.sin(np.pi * (h_of_day - 8) / 10) + np.random.normal(0, 0.2)
    active_load = np.maximum(active_load, 0)
    
    # 3. Phantom Load (Devices left plugged in/standby during off-peak)
    phantom_load = np.zeros_like(hours)
    for i, h in enumerate(hours):
        h_of_day = h % 24
        if h_of_day < 8 or h_of_day > 18:
            # Phantom load exists when office/facility is "closed"
            phantom_load[i] = 1.2 + np.random.normal(0, 0.05)
            
    # AI cuts phantom load to ~0.1 during off peak
    ai_optimized_phantom = np.copy(phantom_load) * 0.1
    
    # Plotting Stacked Area for Unmanaged System
    # We plot Idle, phantom on top of idle, and active on top of phantom (when applicable)
    ax1.plot(hours, idle_load + phantom_load + active_load, label='Total Unmanaged Load', color='black', linewidth=1.5, linestyle='--')
    
    ax1.fill_between(hours, 0, idle_load, label='Idle/Baseline Load', color='#2ca02c', alpha=0.6)
    ax1.fill_between(hours, idle_load, idle_load + phantom_load, label='Phantom Load (Waste)', color='#d62728', alpha=0.6)
    ax1.fill_between(hours, idle_load + phantom_load, idle_load + phantom_load + active_load, label='Active Operational Load', color='#1f77b4', alpha=0.6)
    
    # Draw AI optimization boundary line
    ax1.plot(hours, idle_load + ai_optimized_phantom + active_load, label='AI Optimized Load (Phantom Isolated)', color='#ff7f0e', linewidth=2.5)

    ax1.set_title('48-Hour Facility Energy Profile (Disaggregation)', fontsize=14, fontweight='bold')
    ax1.set_xlabel('Time (Hours)', fontsize=12)
    ax1.set_ylabel('Power Consumption (kW)', fontsize=12)
    ax1.set_xlim(0, 48)
    ax1.set_ylim(0, 6)
    ax1.legend(loc='upper right', fontsize=10)
    
    # ---------------------------------------------------------
    # Subplot 2: 30-Day Cumulative Cost & NPV Savings
    # ---------------------------------------------------------
    days = np.linspace(0, 30, 30)
    
    # Average daily kWh (integrating area under the 24h curve)
    # Unmanaged
    idx_24h = 4 * 24
    daily_unmanaged_kwh = np.trapezoid(idle_load[:idx_24h] + phantom_load[:idx_24h] + active_load[:idx_24h], dx=0.25)
    
    # Optimized
    daily_ai_kwh = np.trapezoid(idle_load[:idx_24h] + ai_optimized_phantom[:idx_24h] + active_load[:idx_24h], dx=0.25)
    
    cost_per_kwh = 0.15 # $0.15 per kWh
    
    # Cumulative Costs
    cumulative_unmanaged = np.cumsum(np.full(30, daily_unmanaged_kwh * cost_per_kwh))
    cumulative_ai = np.cumsum(np.full(30, daily_ai_kwh * cost_per_kwh))
    
    ax2.plot(days, cumulative_unmanaged, label='Cumulative Cost (No AI)', color='#d62728', linewidth=2.5)
    ax2.plot(days, cumulative_ai, label='Cumulative Cost (With AI)', color='#1f77b4', linewidth=2.5)
    
    # Shade the savings region
    ax2.fill_between(days, cumulative_ai, cumulative_unmanaged, color='#2ca02c', alpha=0.2, label='Financial Savings')
    
    total_savings_usd = cumulative_unmanaged[-1] - cumulative_ai[-1]
    
    # Add a text box with scientific metrics
    textstr = '\n'.join((
        r'$\bf{30-Day\ Projections}$',
        r'Avg Wasted Energy: %.1f kWh/day' % (daily_unmanaged_kwh - daily_ai_kwh),
        r'Energy Rate: $%.2f / kWh' % cost_per_kwh,
        r'$\bf{Total\ Financial\ Loss\ Avoided:\ \$%.2f}$' % (total_savings_usd,)
    ))
    props = {'boxstyle': 'round', 'facecolor': 'white', 'alpha': 0.9, 'edgecolor': 'gray'}
    ax2.text(0.02, 0.95, textstr, transform=ax2.transAxes, fontsize=11,
            verticalalignment='top', bbox=props)

    ax2.set_title('30-Day Cumulative Financial Projection', fontsize=14, fontweight='bold')
    ax2.set_xlabel('Time (Days)', fontsize=12)
    ax2.set_ylabel('Cost ($ USD)', fontsize=12)
    ax2.set_xlim(0, 30)
    ax2.set_ylim(0, cumulative_unmanaged[-1] * 1.1)
    ax2.grid(True, which='both', linestyle='--', alpha=0.6)
    ax2.legend(loc='lower right', fontsize=10)
    
    plt.tight_layout(pad=3.0)
    
    # Save Output
    output_dir = os.path.join(os.path.dirname(__file__), "..", "..", "frontend", "assets")
    os.makedirs(output_dir, exist_ok=True)
    out_path = os.path.join(output_dir, "electricity_simulation_plot.png")
    
    plt.savefig(out_path, dpi=300, bbox_inches='tight')
    print(f"Simulation Rendered and Saved: {out_path}")
    
    return out_path

if __name__ == "__main__":
    generate_electricity_simulation()
