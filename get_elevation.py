import requests

def fetch_elevation(coords):
    """
    Fetch elevation data for a list of coordinates using the Open-Elevation API.

    Args:
        coords (list): A list of tuples in the form (latitude, longitude).

    Returns:
        list: A list of dictionaries with 'latitude', 'longitude', and 'elevation' keys.
    """
    # Convert list of tuples to the required format for the API
    payload_coords = [{"latitude": lat, "longitude": lon} for lat, lon in coords]

    url = "https://api.open-elevation.com/api/v1/lookup"
    payload = {"locations": payload_coords}
    headers = {"Accept": "application/json", "Content-Type": "application/json"}

    response = requests.post(url, json=payload)
    response.raise_for_status()  # Raise an error for bad responses

    # Parse the response and return the results
    results = response.json()["results"]

    return results