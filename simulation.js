import * as THREE from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { DRACOLoader } from "three/addons/loaders/DRACOLoader.js";

// Define constants for document elements
const simulationContainer = document.getElementById("simulation-container");
// const sidebar = document.getElementById("sidebar");
/** @type {HTMLInputElement} */
const speedSlider = document.getElementById("rpm-range");
/** @type {HTMLInputElement} */
const speedInput = document.getElementById("rpm-number");
/** @type {HTMLInputElement} */
const feedSlider = document.getElementById("feedrate-range");
/** @type {HTMLInputElement} */
const feedInput = document.getElementById("feedrate-number");
/** @type {HTMLInputElement} */
const depthSlider = document.getElementById("depth-range");
/** @type {HTMLInputElement} */
const depthInput = document.getElementById("depth-number");
/** @type {HTMLInputElement} */
const startButton = document.getElementById("start-button");
/** @type {HTMLInputElement} */
const resetButton = document.getElementById("reset-button");
/** @type {HTMLParagraphElement} */
const statusDisplay = document.getElementById("status");
/** @type {HTMLSpanElement} */
const roughingTimeDisplay = document.getElementById("roughing-time");
/** @type {HTMLSpanElement} */
const finishingTimeDisplay = document.getElementById("finishing-time");
/** @type {HTMLSpanElement} */
const roughingRemovalDisplay = document.getElementById("roughing-removal");
/** @type {HTMLSpanElement} */
const finishingRemovalDisplay = document.getElementById("finishing-removal");

// Define initial simulation parameters
const clock = new THREE.Clock();
let spindleRPM = 1000;
const startingStockLength = 6;
let stockLength = startingStockLength;
let roughingProgress = 0;
let roughedLength = 0;
let finishingProgress = 0;
let finishedLength = 0;
const chuckedLength = 1.5;
const targetLength = stockLength - chuckedLength;
const stockDiameter = 2;
let depthOfCut = 0.02;
let roughingDOC = 0;
let finishingDOC = 0;
let roughedDiameter = 2;
let finishedDiameter = 2;
let feedRate = 0.01; // Inches per revolution
let machineState = "ready";
let notifyState = true;
let roughRemoval = getRemovedVolume(
    stockDiameter,
    roughedDiameter,
    targetLength,
);
let finishRemoval = getRemovedVolume(
    roughedDiameter,
    finishedDiameter,
    targetLength,
);
let roughingTime = 0;
let finishingTime = 0;
let startingTime = 0;
const cylinderSegments = 64;

// Scene: the container for all graphic objects
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x1a1a2e);

// Camera: field of view, aspect ratio, near and far clipping planes
const camera = new THREE.PerspectiveCamera(
    15,
    simulationContainer.clientWidth / simulationContainer.clientHeight,
    0.1,
    100,
);

// Renderer: draws the scene onto a <canvas> element
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(
    simulationContainer.clientWidth,
    simulationContainer.clientHeight,
);
renderer.setPixelRatio(window.devicePixelRatio);
simulationContainer.appendChild(renderer.domElement);

// Set up environment
const pmremGenerator = new THREE.PMREMGenerator(renderer);
const roomEnvironment = new RoomEnvironment();
scene.environment = pmremGenerator.fromScene(roomEnvironment).texture;
roomEnvironment.dispose();
pmremGenerator.dispose();

// Mesh = geometry (the shape) + material (the surface look)
const stockMaterial = new THREE.MeshStandardMaterial({
    color: 0x71797e,
    metalness: 0.9,
    roughness: 0.8,
});
const roughedMaterial = new THREE.MeshStandardMaterial({
    color: 0x71797e,
    metalness: 0.9,
    roughness: 0.5,
});
const finishedMaterial = new THREE.MeshStandardMaterial({
    color: 0x71797e,
    metalness: 0.9,
    roughness: 0.3,
});

const stockGeometry = new THREE.CylinderGeometry(
    stockDiameter / 2,
    stockDiameter / 2,
    stockLength,
    cylinderSegments,
);
stockGeometry.rotateZ(Math.PI / 2);
const stock = new THREE.Mesh(stockGeometry, stockMaterial);

const roughGeometry = new THREE.CylinderGeometry(
    roughedDiameter / 2,
    roughedDiameter / 2,
    stockLength,
    cylinderSegments,
);
roughGeometry.rotateZ(Math.PI / 2);
const rough = new THREE.Mesh(roughGeometry, roughedMaterial);

const finishGeometry = new THREE.CylinderGeometry(
    finishedDiameter / 2,
    finishedDiameter / 2,
    stockLength,
    cylinderSegments,
);
finishGeometry.rotateZ(Math.PI / 2);
const finish = new THREE.Mesh(finishGeometry, finishedMaterial);

const workpiece = new THREE.Group();
workpiece.add(stock);
workpiece.add(rough);
workpiece.add(finish);
scene.add(workpiece);

const dracoLoader = new DRACOLoader();
dracoLoader.setDecoderPath(
    'https://cdn.jsdelivr.net/npm/three@0.160.0/examples/jsm/libs/draco/gltf/'
);

const loader = new GLTFLoader();
loader.setDRACOLoader(dracoLoader)

loader.load("./models/turning_tool_draco.glb", (gltf) => {
    const toolholder = gltf.scene;
    scene.add(toolholder);

    const axesHelper = new THREE.AxesHelper(0.1);

    toolholder.scale.setScalar(1 / 0.0254);
    toolholder.rotation.set(Math.PI / 2, 0, 0);
    toolholder.position.set(3, -1, 0);
    toolholder.add(axesHelper);

    const box = new THREE.Box3().setFromObject(toolholder);
    console.log("Bounding box minimum:", box.min);
    console.log("Bounding box maximum:", box.max);
    console.log("Bounding box center:", box.getCenter(new THREE.Vector3()));
    console.log("Bounding box size:", box.getSize(new THREE.Vector3()));
});

scene.add(new THREE.AxesHelper(2));

// Lights: MeshStandardMaterial looks black without them
scene.add(new THREE.AmbientLight(0xffffff, 0.4));
const sun = new THREE.DirectionalLight(0xffffff, 1.5);
sun.position.set(3, 4, 5);
scene.add(sun);

updateCameraPosition();
animate();

// Animation loop: runs about 60 times per second
function animate() {
    requestAnimationFrame(animate);
    const angularVelocity = (spindleRPM * 2 * Math.PI) / 60;
    const deltaTime = clock.getDelta();
    const rotationIncrement = deltaTime * angularVelocity;
    if (machineState == "roughing") {
        roughingPass(rotationIncrement);
    } else if (machineState == "finishing") {
        finishingPass(rotationIncrement);
    }
    updateModel();
    workpiece.rotation.x += rotationIncrement;
    renderer.render(scene, camera);
    if (notifyState) {
        statusDisplay.textContent = machineState;
        notifyState = false;
    }
}

function roughingPass(rotationIncrement) {
    const feedIncrement = (feedRate * rotationIncrement) / (2 * Math.PI);
    roughingProgress += feedIncrement;
    roughingProgress = Math.min(roughingProgress, targetLength);
    roughedLength = roughingProgress;
    stockLength = startingStockLength - roughingProgress;
    roughingTime = performance.now() - startingTime;
    roughingTimeDisplay.textContent = Math.round(roughingTime / 10) / 100;
    roughRemoval = getRemovedVolume(
        stockDiameter,
        roughedDiameter,
        roughingProgress,
    );
    roughingRemovalDisplay.textContent = Math.round(roughRemoval * 1000) / 1000;
    if (roughedLength == targetLength) {
        setMachineState("roughing done");
        console.log("Roughing time:", roughingTime);
    }
}

function finishingPass(rotationIncrement) {
    const feedIncrement = (feedRate * rotationIncrement) / (2 * Math.PI);
    finishingProgress += feedIncrement;
    finishingProgress = Math.min(finishingProgress, targetLength);
    finishedLength = finishingProgress;
    roughedLength = targetLength - finishingProgress;
    finishingTime = performance.now() - startingTime;
    finishingTimeDisplay.textContent = Math.round(finishingTime / 10) / 100;
    finishRemoval = getRemovedVolume(
        roughedDiameter,
        finishedDiameter,
        finishingProgress,
    );
    finishingRemovalDisplay.textContent =
        Math.round(finishRemoval * 1000) / 1000;
    if (finishedLength == targetLength) {
        setMachineState("processing complete");
        console.log("Finishing time:", finishingTime);
    }
}

function updateModel() {
    stock.scale.x = stockLength / startingStockLength;
    stock.position.x = (stockLength - startingStockLength) / 2;
    rough.scale.set(
        roughedLength / startingStockLength,
        roughedDiameter / stockDiameter,
        roughedDiameter / stockDiameter,
    );
    rough.position.x = stock.position.x + (stockLength + roughedLength) / 2;
    rough.visible = roughedLength !== 0;
    finish.visible = finishedLength !== 0;
    finish.scale.set(
        finishedLength / startingStockLength,
        finishedDiameter / stockDiameter,
        finishedDiameter / stockDiameter,
    );
    finish.position.x = rough.position.x + (roughedLength + finishedLength) / 2;
}

function updateCameraPosition() {
    const framingFactor = 1.6;
    const targetWidth = startingStockLength * framingFactor;
    const targetHeight = stockDiameter * framingFactor;

    const halfFov = THREE.MathUtils.degToRad(camera.fov) / 2;

    const horizontalDistance =
        targetWidth / (2 * camera.aspect * Math.tan(halfFov));
    const verticalDistance = targetHeight / (2 * Math.tan(halfFov));

    camera.position.z = Math.max(horizontalDistance, verticalDistance);
}

function updateDepth() {
    if (machineState == "ready") {
        roughingDOC = depthOfCut;
        roughedDiameter = stockDiameter - 2 * roughingDOC;
        console.log("Rough dia:", roughedDiameter);
    } else if (machineState == "roughing done") {
        finishingDOC = depthOfCut;
        finishedDiameter = roughedDiameter - 2 * finishingDOC;
        console.log("Finished dia:", finishedDiameter);
    }
}

function setMachineState(state) {
    machineState = state;
    notifyState = true;
    if (["roughing", "finishing", "processing complete"].includes(state)) {
        depthInput.disabled = true;
        depthSlider.disabled = true;
    } else {
        depthInput.disabled = false;
        depthSlider.disabled = false;
    }
}

function getRemovedVolume(startingDiameter, endingDiameter, length) {
    const materialRemoval =
        Math.PI *
        ((startingDiameter / 2) ** 2 - (endingDiameter / 2) ** 2) *
        length;

    return materialRemoval;
}

function readDOC() {
    if (!Number.isNaN(depthInput.valueAsNumber)) {
        depthOfCut =
            Math.round(
                Math.max(0.005, Math.min(depthInput.valueAsNumber, 0.1)) * 1000,
            ) / 1000;
        depthInput.value = depthOfCut;
        depthSlider.value = depthInput.value;
    } else {
        depthInput.value = depthOfCut;
    }
}

// Event listeners
speedSlider.addEventListener("input", () => {
    spindleRPM = speedSlider.valueAsNumber;
    speedInput.value = speedSlider.value;
});
speedInput.addEventListener("change", () => {
    if (!Number.isNaN(speedInput.valueAsNumber)) {
        spindleRPM = Math.round(
            Math.max(0, Math.min(speedInput.valueAsNumber, 3000)),
        );
        speedInput.value = spindleRPM;
        speedSlider.value = speedInput.value;
    } else {
        speedInput.value = spindleRPM;
    }
});
feedSlider.addEventListener("input", () => {
    feedRate = feedSlider.valueAsNumber;
    feedInput.value = feedSlider.value;
});
feedInput.addEventListener("change", () => {
    if (!Number.isNaN(feedInput.valueAsNumber)) {
        feedRate =
            Math.round(
                Math.max(0.005, Math.min(feedInput.valueAsNumber, 0.03)) * 1000,
            ) / 1000;
        feedInput.value = feedRate;
        feedSlider.value = feedInput.value;
    } else {
        feedInput.value = feedRate;
    }
});
depthSlider.addEventListener("input", () => {
    depthOfCut = depthSlider.valueAsNumber;
    depthInput.value = depthSlider.value;
});
depthInput.addEventListener("change", readDOC);
startButton.addEventListener("click", () => {
    if (machineState == "ready") {
        readDOC();
        updateDepth();
        setMachineState("roughing");
        startingTime = performance.now();
    } else if (machineState == "roughing done") {
        readDOC();
        updateDepth();
        setMachineState("finishing");
        startingTime = performance.now();
    }
});
resetButton.addEventListener("click", () => {
    setMachineState("ready");
    stockLength = startingStockLength;
    roughedLength = 0;
    finishedLength = 0;
    roughingProgress = 0;
    finishingProgress = 0;
    roughingTimeDisplay.textContent = "----";
    finishingTimeDisplay.textContent = "----";
    depthInput.value = roughingDOC;
    depthSlider.value = roughingDOC;
    depthOfCut = roughingDOC;
});
// Keep the view correct when the window is resized
window.addEventListener("resize", () => {
    camera.aspect =
        simulationContainer.clientWidth / simulationContainer.clientHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(
        simulationContainer.clientWidth,
        simulationContainer.clientHeight,
    );

    updateCameraPosition();
});
