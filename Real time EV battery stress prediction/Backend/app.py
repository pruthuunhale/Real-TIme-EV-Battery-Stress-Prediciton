from flask import Flask, request, jsonify
from flask_cors import CORS
import joblib
import numpy as np
import os

app = Flask(__name__)
CORS(app)

# Load model safely
MODEL_PATH = os.path.join(os.path.dirname(__file__), "battery_stress_model.pkl")
model = joblib.load(MODEL_PATH)

@app.route("/predict", methods=["POST"])
def predict():
    data = request.get_json(force=True)

    features = np.array([[
        data["voltage"],
        data["current"],
        data["temperature"],
        data["soc"],
        data["delta_current"],
        data["delta_temperature"],
        data["total_load_passengers"],
        data["road_condition"]
    ]])

    stress = model.predict(features)[0]
    stress = float(np.clip(stress, 0, 100))

    return jsonify({"stress": stress})

if __name__ == "__main__":
    print("🚀 Starting EV Battery Stress API...")
    app.run(host="127.0.0.1", port=5000, debug=True)
