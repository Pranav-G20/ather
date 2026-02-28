import numpy as np
import matplotlib.pyplot as plt
import os

def generate_waste_simulation():
    """
    Generates a MATLAB-style scientific plot simulating Waste Logistics Optimization.
    Visualizes bin fill levels (Sawtooth pattern) and a cumulative 30-day Fuel/Distance 
    savings curve comparing Static Routes vs AI-Driven Routes.
    """
    plt.style.use('seaborn-v0_8-whitegrid')
    fig, (ax1, ax2) = plt.subplots(2, 1, figsize=(12, 10), dpi=150)
    
    # ---------------------------------------------------------
    # Subplot 1: 14-Day Bin Fill Level & Pickups (Single High-Traffic Bin)
    # ---------------------------------------------------------
    days = 14
    intervals_per_day = 24
    total_intervals = days * intervals_per_day
    t_14d = np.linspace(0, days, total_intervals)
    
    # Simulate a bin filling up with diurnal variance
    # Fill rate is higher during the day, lower at night
    base_fill_rate = 1.5 # % per hour
    daily_variance = 1.0 * np.sin(np.pi * (t_14d % 1 - 0.3) / 0.5)
    daily_variance = np.maximum(daily_variance, 0.2)
    fill_rate = base_fill_rate * daily_variance + np.random.normal(0, 0.2, total_intervals)
    fill_rate = np.maximum(fill_rate, 0.1) # Always filling slightly
    
    # Unmanaged (Static Pickup every 3 days at 00:00)
    static_fill = np.zeros(total_intervals)
    static_overflows: int = 0
    pickup_days_static = [3, 6, 9, 12]
    
    # AI Managed (Pickup only when > 85%, or predicted to overflow)
    ai_fill = np.zeros(total_intervals)
    ai_pickups = []
    
    current_static = 0.0
    current_ai = 0.0
    
    for i in range(total_intervals):
        current_static += fill_rate[i]
        current_ai += fill_rate[i]
        
        # Track overflow time for unmanaged
        if current_static > 100:
            static_overflows = static_overflows + 1 # type: ignore
            current_static = 100 # Capped at 100%, but waste is spilling on floor
            
        static_fill[i] = current_static
        ai_fill[i] = current_ai
        
        # Perform Static Pickups
        day_index = t_14d[i]
        if i > 0 and int(day_index) > int(t_14d[i-1]) and int(day_index) in pickup_days_static:
            current_static = 0.0
            
        # Perform AI Pickups (AI dispatches truck when fill > 85%)
        # Just simulate the truck arriving exactly when it hits 87% to show threshold tracking
        if current_ai > 87.0:
            ai_pickups.append(day_index)
            current_ai = 0.0
            
    # Plot Subplot 1
    ax1.plot(t_14d, static_fill, label='Static Route Fill Level (Every 3 Days)', color='#d62728', linewidth=2.0)
    ax1.plot(t_14d, ai_fill, label='AI-Optimized Route (On-Demand)', color='#1f77b4', linewidth=2.0)
    
    # Highlight Overflow Danger Zone
    ax1.axhspan(100, 110, color='red', alpha=0.15, label='Overflow / Health Hazard Zone')
    
    # Mark Pickups
    for pd in pickup_days_static:
        ax1.axvline(x=pd, color='#d62728', linestyle=':', alpha=0.5)
        
    for pd in ai_pickups:
        ax1.axvline(x=pd, color='#1f77b4', linestyle='--', alpha=0.7)
        ax1.plot(pd, 87.0, 'bo', markersize=6)
        
    ax1.set_title('14-Day Smart Bin Telemetry (High-Traffic Zone)', fontsize=14, fontweight='bold')
    ax1.set_xlabel('Time (Days)', fontsize=12)
    ax1.set_ylabel('Bin Fill Percentage (%)', fontsize=12)
    ax1.set_xlim(0, 14)
    ax1.set_ylim(0, 110)
    ax1.legend(loc='upper left', fontsize=10)
    
    # ---------------------------------------------------------
    # Subplot 2: 30-Day Fleet Logistics (Cumulative Miles Driven)
    # ---------------------------------------------------------
    # Assume a campus with 50 bins.
    num_bins = 50
    miles_per_bin_visit = 2.5
    
    # Static Route: Visits all 50 bins every 3 days (10 visits in 30 days)
    # 50 bins * 2.5 miles = 125 miles per static sweep
    static_sweeps = 10
    static_miles_per_sweep = num_bins * miles_per_bin_visit
    
    # AI Route: Only visits bins that need it. Bins fill at different rates.
    # On average, a bin needs pickup every 4.5 days instead of 3.
    # 30 days / 4.5 = ~6.6 pickups per bin per month * 50 bins = 333 bin visits.
    # Vs Static: 50 bins * 10 sweeps = 500 bin visits.
    
    days_30 = np.linspace(0, 30, 30)
    
    static_cumulative_miles = np.zeros(30)
    ai_cumulative_miles = np.zeros(30)
    
    current_static_miles: float = 0
    current_ai_miles: float = 0
    
    for day in range(30):
        # Static sweep logic
        if day % 3 == 0 and day > 0:
            current_static_miles = current_static_miles + static_miles_per_sweep # type: ignore
            
        static_cumulative_miles[day] = current_static_miles
        
        # AI Routing grows linearly for simplicity of simulation as routes are dynamically packed daily
        # 333 total visits / 30 days = 11 visits per day * 2.5 miles = 27.5 miles a day
        current_ai_miles = current_ai_miles + (333 / 30.0) * miles_per_bin_visit # type: ignore
        ai_cumulative_miles[day] = current_ai_miles

    ax2.plot(days_30, static_cumulative_miles, drawstyle='steps-post', label='Static Fleet Routing (Rigid)', color='#d62728', linewidth=2.5)
    ax2.plot(days_30, ai_cumulative_miles, label='AI Computer Vision Routing (Dynamic)', color='#2ca02c', linewidth=2.5)
    
    ax2.fill_between(days_30, ai_cumulative_miles, static_cumulative_miles, color='#2ca02c', alpha=0.2, label='Miles Saved')
    
    # Calculate Impact (Diesel is ~5 MPG for garbage trucks, $4.20/gal, 10.18 kg CO2/gal)
    miles_saved = static_cumulative_miles[-1] - ai_cumulative_miles[-1]
    gallons_saved = miles_saved / 5.0
    cost_saved = gallons_saved * 4.20
    co2_saved = gallons_saved * 10.18
    
    textstr = '\n'.join((
        r'$\bf{30-Day\ Fleet\ Efficiency\ Gains}$',
        r'Total Miles Driven (Static): %.0f mi' % static_cumulative_miles[-1],
        r'Total Miles Driven (AI): %.0f mi' % ai_cumulative_miles[-1],
        r'$\bf{Fuel\ Wasted\ Avoided:\ %.1f\ Gal}$' % gallons_saved,
        r'$\bf{Logistics\ Cost\ Saved:\ \$%.2f}$' % cost_saved,
        r'$\bf{Emissions\ Prevented:\ %.1f\ kg\ CO_2}$' % co2_saved
    ))
    props = {'boxstyle': 'round', 'facecolor': 'white', 'alpha': 0.9, 'edgecolor': 'gray'}
    ax2.text(0.02, 0.95, textstr, transform=ax2.transAxes, fontsize=11,
            verticalalignment='top', bbox=props)

    ax2.set_title('30-Day Campus Route Optimization (Cumulative Fleet Distance)', fontsize=14, fontweight='bold')
    ax2.set_xlabel('Time (Days)', fontsize=12)
    ax2.set_ylabel('Cumulative Miles Driven', fontsize=12)
    ax2.set_xlim(0, 30)
    ax2.set_ylim(0, 1400)
    ax2.grid(True, which='both', linestyle='--', alpha=0.6)
    ax2.legend(loc='lower right', fontsize=10)
    
    plt.tight_layout(pad=3.0)
    
    # Save Output
    output_dir = os.path.join(os.path.dirname(__file__), "..", "..", "frontend", "assets")
    os.makedirs(output_dir, exist_ok=True)
    out_path = os.path.join(output_dir, "waste_logistics_simulation_plot.png")
    
    plt.savefig(out_path, dpi=300, bbox_inches='tight')
    print(f"Simulation Rendered and Saved: {out_path}")
    
    return out_path

if __name__ == "__main__":
    generate_waste_simulation()
