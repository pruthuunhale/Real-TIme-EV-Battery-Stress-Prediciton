import * as THREE from "https://unpkg.com/three@0.158.0/build/three.module.js";

/* ===== ORIGINAL CONSTANTS ===== */
const AMBIENT_TEMP = 25;
const NOMINAL_VOLTAGE = 300;
const VOLTAGE_RAMP_RATE = 0.015;
const MIN_OPERATING_VOLTAGE = 180;

/* ===== STATE ===== */
let systemOn = false;
let animationId = null;

let speed = 0;
let throttleRamp = 0;

let soc = 100, stress = 0;
let current = 0, voltage = 0, temperature = 30;

let prevCurrent = 0;
let prevTemp = temperature;

let lastStressCall = 0;
const STRESS_API_INTERVAL = 200;

let throttle = false, brake = false;

/* ===== UI ===== */
const needle = document.getElementById("needle");
const speedText = document.getElementById("speed");
const socText = document.getElementById("socText");
const stressText = document.getElementById("stressText");
const vText = document.getElementById("vText");
const iText = document.getElementById("iText");
const tText = document.getElementById("tText");
const socRing = document.getElementById("socRing");
const stressRing = document.getElementById("stressRing");

const passengersEl = document.getElementById("passengers");
const roadEl = document.getElementById("road");

/* ===== INPUT ===== */
addEventListener("keydown", e => {
  if (e.key === "w") throttle = true;
  if (e.key === "s") brake = true;
});
addEventListener("keyup", e => {
  if (e.key === "w") throttle = false;
  if (e.key === "s") brake = false;
});

/* ===== THREE ===== */
const scene = new THREE.Scene();
scene.fog = new THREE.Fog(0x000000, 12, 220);

const camera = new THREE.PerspectiveCamera(70, innerWidth / innerHeight, 0.1, 500);
camera.position.set(0, 1.45, 2.8);
camera.lookAt(0, 0.35, -60);

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(innerWidth, innerHeight);
renderer.setPixelRatio(devicePixelRatio);
document.body.appendChild(renderer.domElement);

scene.add(new THREE.AmbientLight(0x222222, 0.8));

const roadMesh = new THREE.Mesh(
  new THREE.PlaneGeometry(22, 600),
  new THREE.MeshStandardMaterial({ color: 0x141414 })
);
roadMesh.rotation.x = -Math.PI / 2;
roadMesh.position.set(0, -1.1, -260);
scene.add(roadMesh);

const lanes = [];
for (let i = 0; i < 140; i++) {
  const mark = new THREE.Mesh(
    new THREE.PlaneGeometry(0.28, 6),
    new THREE.MeshBasicMaterial({ color: 0xe0e0e0 })
  );
  mark.rotation.x = -Math.PI / 2;
  mark.position.set(0, -1.09, -i * 7);
  lanes.push(mark);
  scene.add(mark);
}
// ===== SIDE LANE LINES =====
const sideLanes = [];

const laneZLength = 600;
const laneWidth = 0.18;
const roadHalfWidth = 11; // since road width = 22

// Left & Right positions
const sidePositions = [
  -roadHalfWidth + 0.8, // left white line
  roadHalfWidth - 0.8  // right white line
];

sidePositions.forEach(xPos => {
  const lane = new THREE.Mesh(
    new THREE.PlaneGeometry(laneWidth, laneZLength),
    new THREE.MeshBasicMaterial({ color: 0xffffff })
  );
  lane.rotation.x = -Math.PI / 2;
  lane.position.set(xPos, -1.09, -laneZLength / 2);
  sideLanes.push(lane);
  scene.add(lane);
});

/* ===== RESET (ARCHITECTURE ONLY) ===== */
function resetSystem() {
  speed = 0;
  throttleRamp = 0;
  current = 0;
  voltage = 0;
  stress = 0;
  soc = 100;
  temperature = 30;

  prevCurrent = 0;
  prevTemp = temperature;

  speedText.textContent = "0";
  socText.textContent = "0%";
  stressText.textContent = "0%";
  vText.textContent = "0";
  iText.textContent = "0";
  tText.textContent = "30";

  socRing.style.background =
    `conic-gradient(#00e5ff 0deg, transparent 0deg)`;
  stressRing.style.background =
    `conic-gradient(#00ff88 0deg, transparent 0deg)`;
  needle.style.transform = `rotate(-130deg)`;
}

/* ===== BUTTONS (MOVED OUT OF LOOP) ===== */
startBtn.onclick = () => {
  if (!systemOn) {
    systemOn = true;
    animate();
  }
};

stopBtn.onclick = () => {
  systemOn = false;
  cancelAnimationFrame(animationId);
  resetSystem();
};

/* ===== MAIN LOOP (LOGIC UNCHANGED) ===== */
function animate() {
  if (!systemOn) return;
  animationId = requestAnimationFrame(animate);

  const passengers = +passengersEl.value;
  const roadCond = +roadEl.value;

  const load = 1 + passengers * 0.2 + roadCond * 0.4;
  const maxAccel = 1.9 / load;

  throttleRamp += ((throttle ? 1 : 0) - throttleRamp) * 0.07;

  let accel = throttleRamp * maxAccel;
  if (brake) accel = -0.2;

  const rollingDrag = 0.02;
  const aeroDrag = 0.000085 * speed * speed;
  accel -= (rollingDrag + aeroDrag);

  speed += accel;
  speed = Math.max(0, Math.min(speed, 160));

  /* ===== ORIGINAL ELECTRICAL LOGIC ===== */
  current = speed < 2
    ? 30 + passengers * 8
    : 70 + speed * 2.0 * load;

  current = Math.min(current, 600);

  if (voltage < NOMINAL_VOLTAGE) {
    voltage += (NOMINAL_VOLTAGE - voltage) * VOLTAGE_RAMP_RATE;
  }

  if (speed > 2) {
    const sag = current * 0.02;
    voltage = Math.max(
      MIN_OPERATING_VOLTAGE,
      voltage - sag
    );
  }

  voltage = Math.max(0, Math.min(voltage, NOMINAL_VOLTAGE));

  if (voltage < MIN_OPERATING_VOLTAGE + 40) {
    const factor =
      (voltage - MIN_OPERATING_VOLTAGE) / 40;
    current *= Math.max(0.2, factor);
  }

  /* ===== ORIGINAL THERMAL ===== */
  const heating = 0.00005 * current * current;
  const cooling = speed > 5
    ? 0.015 * (temperature - AMBIENT_TEMP)
    : 0.03 * (temperature - AMBIENT_TEMP);

  temperature += (heating - cooling) * 0.025;
  temperature = Math.min(70, Math.max(AMBIENT_TEMP, temperature));

  /* ===== ORIGINAL SOC ===== */
  const powerKW = (voltage * current) / 1000;
  soc -= powerKW * 0.000125;
  soc = Math.max(10, soc);

  /* ===== ML STRESS (UNCHANGED) ===== */
  const deltaCurrent = Math.abs(current - prevCurrent);
  const deltaTemp = Math.abs(temperature - prevTemp);

  prevCurrent = current;
  prevTemp = temperature;

  const now = performance.now();
  if (now - lastStressCall > STRESS_API_INTERVAL) {
    lastStressCall = now;

    fetch("http://127.0.0.1:5000/predict", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        voltage,
        current,
        temperature,
        soc,
        delta_current: deltaCurrent,
        delta_temperature: deltaTemp,
        total_load_passengers: passengers,
        road_condition: roadCond
      })
    })
      .then(r => r.json())
      .then(d => stress = Math.min(d.stress, 95))
      .catch(console.error);
  }

  /* ===== UI ===== */
  needle.style.transform =
    `rotate(${-130 + (speed / 160) * 260}deg)`;

  speedText.textContent = speed.toFixed(0);
  socText.textContent = soc.toFixed(0) + "%";
  stressText.textContent = stress.toFixed(0) + "%";
  vText.textContent = voltage.toFixed(0);
  iText.textContent = current.toFixed(0);
  tText.textContent = temperature.toFixed(1);

  socRing.style.background =
    `conic-gradient(#00e5ff ${soc * 3.6}deg, transparent ${soc * 3.6}deg)`;

  const stressColor =
    stress < 40 ? "#00ff88" :
      stress < 65 ? "#ffcc00" :
        "#ff3333";

  stressRing.style.background =
    `conic-gradient(${stressColor} ${stress * 3.6}deg, transparent ${stress * 3.6}deg)`;

  lanes.forEach(l => {
    if (speed > 0.5) {
      l.position.z += speed * 0.18;
      if (l.position.z > 6) l.position.z = -500;
    }
  });

  tText.classList.toggle("temp-hot", temperature > 50);
  infoPanel.classList.toggle("stress-high", stress > 70);

  renderer.render(scene, camera);
}
