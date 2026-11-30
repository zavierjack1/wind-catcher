from pathlib import Path
import matplotlib.pyplot as plt
import pandas as pd
import pandas as pd
import matplotlib.pyplot as plt
from matplotlib.widgets import Slider
from pandas.plotting import scatter_matrix

def plot_wind_vectors(daily_data):
    # Load the daily_data DataFrame (assuming it's already created)
    # daily_data should have columns: date, latitude, longitude, wind_u, wind_v, elevation
    # Example: daily_data = pd.read_csv('daily_data.csv')

    # Ensure the date column is in datetime format
    daily_data['date'] = pd.to_datetime(daily_data['date'])

    # Get the unique dates
    unique_dates = daily_data['date'].unique()

    # Create the figure and axis
    fig, ax = plt.subplots(figsize=(12, 8))
    ax.set_aspect('equal')
    plt.subplots_adjust(bottom=0.2)  # Leave space for the slider

    # Initial day to display
    initial_day = 0
    global colorbar
    colorbar = None
    # Function to update the plot for a given day
    def update_plot(day_index):
        global colorbar  # Use the global variable to manage the colorbar
        ax.clear()
        
        # Filter data for the selected day
        day_data = daily_data[daily_data['date'] == unique_dates[day_index]]
        
        # Scatter plot for elevation
        scatter = ax.scatter(
            day_data['longitude'], day_data['latitude'],
            c=day_data['elevation'], cmap='viridis', s=100
        )
        
        # Add wind vectors
        ax.quiver(
            day_data['longitude'], day_data['latitude'],
            day_data['wind_u'], day_data['wind_v'],
            scale=50, color='black'
        )
        
        # Remove the previous colorbar if it exists
        if colorbar:
            colorbar.remove()
        
        # Add a new colorbar for elevation
        colorbar = plt.colorbar(scatter, ax=ax)
        colorbar.set_label('Elevation')
        
        # Set plot labels and title
        ax.set_title(f"Wind Vectors and Elevation on {unique_dates[day_index].date()}")
        ax.set_xlabel("Longitude")
        ax.set_ylabel("Latitude")
        ax.grid(True)
        
    # Initial plot
    update_plot(initial_day)

    # Add interactivity with a slider
    ax_slider = plt.axes([0.2, 0.05, 0.6, 0.03])  # Position of the slider
    slider = Slider(ax_slider, 'Day', 0, len(unique_dates) - 1, valinit=initial_day, valstep=1)

    # Update the plot when the slider value changes
    def slider_update(val):
        update_plot(int(slider.val))
        fig.canvas.draw_idle()

    slider.on_changed(slider_update)

    # Show the plot
    plt.show()


def histogram_weather_data(weather_data, attributes):
    attributes = ["temperature_2m", "wind_speed_100m", "elevation"]
    scatter_matrix(weather_data[attributes], figsize=(12, 8))

def plot_points(weather_data):
    # Create the scatter plot and capture the Axes object
    ax = weather_data.plot(kind="scatter", x="longitude", y="latitude", grid=True)
    # Set the aspect ratio to 'equal'
    ax.set_aspect('equal')
    # Show the plot
    plt.show()

def plot_windspeed_by_day(daily_data):
    # Ensure the date column is in datetime format
    daily_data['date'] = pd.to_datetime(daily_data['date'])

    # Create a new column for "day of the year" (ignoring the year)
    daily_data['day_of_year'] = daily_data['date'].dt.strftime('%m-%d')  # Format as MM-DD

    # Aggregate wind speed by day of the year
    aggregated_data = daily_data.groupby('day_of_year').agg({
        'wind_speed_100m': 'mean'  # Take the mean wind speed for each day of the year
    }).reset_index()

    # Sort the aggregated data by "day_of_year"
    aggregated_data = aggregated_data.sort_values(by='day_of_year')

    # Plot wind speed against days (ignoring year)
    plt.figure(figsize=(12, 6))
    plt.plot(aggregated_data['day_of_year'], aggregated_data['wind_speed_100m'], label='Average Wind Speed (100m)', color='blue')

    # Add labels and title
    plt.xlabel('Day of Year (MM-DD)')
    plt.ylabel('Wind Speed (m/s)')
    plt.title('Average Wind Speed Over the Year (Ignoring Year)')
    plt.grid(True)
    plt.legend()

    # Get the indices and labels for the first of each month
    first_of_month = aggregated_data[aggregated_data['day_of_year'].str.endswith('-01')]
    ticks = first_of_month.index
    labels = first_of_month['day_of_year']

    # Set x-axis ticks and labels
    plt.xticks(
        ticks=ticks,
        labels=labels,
        rotation=45
    )

    # Show the plot
    plt.show()