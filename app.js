
// ==============================
//  SUPABASE CONFIGURATION
// ==============================
const SUPABASE_URL = "https://cdlnlhdeslmdzwbkskqc.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_i5h1CPV7RNrK13PSV9ADxw_wZtD1l8z";
const supabaseClient = supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
const BUCKET = "models";

// ==============================
//  BABYLON.JS SETUP
// ==============================
let engine, currentScene;
let selectedSessionMode = null;
const canvas = document.getElementById("renderCanvas");

// Standalone headsets only show the real room (passthrough) in an immersive-ar
// session, and their browsers have no DOM overlay, so AR there uses an in-world panel.
const IS_HEADSET = /OculusBrowser|Quest|Pico|Wolvic/i.test(navigator.userAgent);

function addClick(id, fn) {
  const el = document.getElementById(id);
  if (el) el.onclick = fn;
}

// Which immersive modes this browser can open, filled in once at startup
const xrSupport = { "immersive-vr": false, "immersive-ar": false };
const xrSupportReady = (async () => {
  if (!navigator.xr) return;
  for (const mode of Object.keys(xrSupport)) {
    try { xrSupport[mode] = await navigator.xr.isSessionSupported(mode); } catch (e) { /* unsupported */ }
  }
})();

function anyXRSupported() {
  return xrSupport["immersive-vr"] || xrSupport["immersive-ar"];
}

async function showXRModeModal() {
  await xrSupportReady;
  if (!anyXRSupported()) {
    alert("This browser can't open VR or AR. Open the site on a phone or headset to use them.");
    return;
  }
  const choices = { "btn-choose-vr": "immersive-vr", "btn-choose-ar": "immersive-ar" };
  Object.entries(choices).forEach(([id, mode]) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.disabled = !xrSupport[mode];
    el.title = xrSupport[mode] ? "" : "Not supported on this device";
  });
  const modal = document.getElementById("xr-mode-modal");
  if (modal) modal.style.display = "flex";
}

// Taps on the AR overlay's buttons must not also count as a tap in the 3D scene
// (which would place or move the model).
document.querySelectorAll("#xr-overlay > :not(.placement-guide)").forEach(el => {
  el.addEventListener("beforexrselect", e => e.preventDefault());
});

// Signed links work whether or not the models bucket is public, so the bucket can be private.
async function getModelUrl(user, filename) {
  const { data, error } = await supabaseClient.storage.from(BUCKET)
    .createSignedUrl(`${user.id}/${filename}`, 60 * 60);
  if (error || !data || !data.signedUrl) {
    throw new Error(`Could not get a link to ${filename}` + (error ? `: ${error.message}` : ""));
  }
  return data.signedUrl;
}

// Loads a model file into the scene and returns one root node that holds all of it.
// Files with several top-level meshes (common in .obj) get a shared "modelRoot" parent,
// so moving, scaling and rotating affect the whole model.
async function importModel(scene, url, filename) {
  const ext = "." + filename.split(".").pop().toLowerCase();
  const result = await BABYLON.SceneLoader.ImportMeshAsync("", url, "", scene, null, ext);
  if (!result.meshes.length) throw new Error(`No meshes found in ${filename}`);
  result.meshes.forEach(m => { m.isPickable = true; });
  const tops = result.meshes.filter(m => !m.parent);
  if (tops.length === 1) return tops[0];
  const root = new BABYLON.Mesh("modelRoot", scene);
  tops.forEach(m => { m.parent = root; });
  return root;
}

function updateXRButton() {
  const btnXR = document.getElementById("enter-xr");
  if (!btnXR) return;
  // Entering XR needs both a mode and a loaded model
  if (selectedSessionMode && currentScene && currentScene._modelRoot) {
    btnXR.disabled = false;
    btnXR.style.pointerEvents = "auto";
    if (selectedSessionMode === "immersive-vr") btnXR.innerText = "Enter VR";
    else btnXR.innerText = IS_HEADSET ? "Enter Passthrough" : "Enter AR";
  } else {
    btnXR.disabled = true;
    btnXR.style.pointerEvents = "none";
    btnXR.innerText = selectedSessionMode ? "Select a model" : "Enter WebXR";
  }
}

addClick("btn-choose-vr", () => {
  selectedSessionMode = "immersive-vr";
  const modal = document.getElementById("xr-mode-modal");
  if (modal) modal.style.display = "none";
  updateXRButton();
});

addClick("btn-choose-ar", () => {
  selectedSessionMode = "immersive-ar";
  const modal = document.getElementById("xr-mode-modal");
  if (modal) modal.style.display = "none";
  updateXRButton();
});

addClick("xr-mode-btn", () => showXRModeModal());

// Clicking outside the dialog closes it without changing the mode
const xrModeModal = document.getElementById("xr-mode-modal");
if (xrModeModal) {
  xrModeModal.addEventListener("click", e => {
    if (e.target === xrModeModal) xrModeModal.style.display = "none";
  });
}

if (IS_HEADSET) {
  const vrChoice = document.getElementById("btn-choose-vr");
  const arChoice = document.getElementById("btn-choose-ar");
  if (vrChoice) vrChoice.textContent = "Virtual Room (VR)";
  if (arChoice) arChoice.textContent = "Passthrough (AR)";
}

addClick("toggle-ui-btn", () => {
  const btn = document.getElementById("toggle-ui-btn");
  const targets = [document.querySelector(".note"), document.getElementById("viewer-controls")];
  const isCollapsed = targets[0] && targets[0].classList.contains("ui-collapsed");
  targets.forEach(el => { if (el) el.classList.toggle("ui-collapsed"); });
  if (btn) btn.textContent = isCollapsed ? "Hide UI" : "Show UI";
});

// model: { url, filename } or null for an empty scene
async function createScene(engine, canvas, model = null) {
  const scene = new BABYLON.Scene(engine);
  scene.clearColor = new BABYLON.Color4(0, 0, 0, 0);
  scene._modelRoot = null;
  scene.enablePhysics(new BABYLON.Vector3(0, -9.81, 0), new BABYLON.CannonJSPlugin());

  const camera = new BABYLON.ArcRotateCamera("camera",
    Math.PI / 2, Math.PI / 3, 5, BABYLON.Vector3.Zero(), scene
  );
  camera.attachControl(canvas, true);
  new BABYLON.HemisphericLight("hemi", new BABYLON.Vector3(0, 1, 0), scene);

  if (model) {
    try {
      scene._modelRoot = await importModel(scene, model.url, model.filename);
    } catch (e) {
      scene.dispose();
      throw e;
    }
  }
  return scene;
}

async function setupXR(scene) {
  const btnXR = document.getElementById("enter-xr");
  const xrInfo = document.getElementById("xr-info");
  const xrInfoText = document.getElementById("xr-info-text");
  const placementGuide = document.getElementById("placement-guide");
  const repositionBtn = document.getElementById("ar-reposition-btn");

  if (!("xr" in navigator)) return;
  document.getElementById("xr-wrapper").removeAttribute("title");
  updateXRButton();

  let xr = null;
  let twistObserver = null;
  let vrRotateObserver = null;
  let vrHelpPlane = null;
  let vrHudPlane = null;
  let arReticle = null;
  let instrAutoHideTimer = null;
  let arLight = null;
  let shadowGenerator = null;
  let shadowPlane = null;
  let arShadowObserver = null;

  function getModelRoot() {
    if (scene._modelRoot) return scene._modelRoot;
    return scene.meshes.find(m =>
      m.getTotalVertices() > 0 &&
      m.name !== "__root__" &&
      m.name !== "" &&
      !m.name.startsWith("Background")
    );
  }

  function setInfoText(t) { if (xrInfoText) xrInfoText.textContent = t; }

  function normalizeModelSize(mesh, targetMeters) {
    const b = mesh.getHierarchyBoundingVectors(true);
    const size = b.max.subtract(b.min).length();
    // Scale relative to the current size: works after earlier resizes and keeps glTF's mirrored z
    if (size > 0) mesh.scaling.scaleInPlace(targetMeters / size);
  }

  function rotateMeshY(mesh, delta) {
    if (mesh.rotationQuaternion) {
      mesh.rotationQuaternion = BABYLON.Quaternion.RotationAxis(
        BABYLON.Vector3.Up(), delta
      ).multiply(mesh.rotationQuaternion);
    } else {
      mesh.rotation.y += delta;
    }
  }

  // Behaviors added while the scene is still loading (e.g. controller models) attach
  // later, and detaching one that never attached throws, so never let that escape.
  function clearBehaviors(m) {
    m.behaviors.slice().forEach(b => {
      try { m.removeBehavior(b); } catch (e) { console.warn("Behavior cleanup failed:", e); }
    });
  }

  function disposeVROverlays() {
    if (vrRotateObserver) { scene.onBeforeRenderObservable.remove(vrRotateObserver); vrRotateObserver = null; }
    if (vrHelpPlane && !vrHelpPlane.isDisposed()) { vrHelpPlane.dispose(); vrHelpPlane = null; }
    if (vrHudPlane && !vrHudPlane.isDisposed()) { vrHudPlane.dispose(); vrHudPlane = null; }
  }

  function disposeARSession() {
    if (instrAutoHideTimer) { clearTimeout(instrAutoHideTimer); instrAutoHideTimer = null; }
    if (arShadowObserver) { scene.onBeforeRenderObservable.remove(arShadowObserver); arShadowObserver = null; }
    if (arLight) { arLight.dispose(); arLight = null; }
    if (shadowGenerator) { shadowGenerator.dispose(); shadowGenerator = null; }
    if (shadowPlane) { shadowPlane.dispose(); shadowPlane = null; }
    if (arReticle && !arReticle.isDisposed()) { arReticle.dispose(); arReticle = null; }
    const arControlsEl = document.getElementById("ar-controls");
    const arSwitcherEl = document.getElementById("ar-model-switcher");
    const arInstrEl = document.getElementById("ar-instructions");
    const arExitEl = document.getElementById("ar-exit-btn");
    const arInfoBtnEl = document.getElementById("ar-info-btn");
    if (arControlsEl) arControlsEl.style.display = "none";
    if (arSwitcherEl) arSwitcherEl.style.display = "none";
    if (arInstrEl) arInstrEl.style.display = "none";
    if (arInfoBtnEl) arInfoBtnEl.style.display = "none";
    if (arExitEl) { arExitEl.style.display = "none"; arExitEl.onclick = null; }
    ["ar-rotate-left", "ar-rotate-right", "ar-scale-up", "ar-scale-down", "ar-reposition-btn", "ar-reset-btn", "ar-instr-close", "ar-info-btn"].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.onclick = null;
    });
  }

  // In-world control panel for headsets (VR and passthrough), where HTML overlays can't be shown.
  // buttons: [{ label, onClick(btn), bg?, hoverBg?, color? }]
  function createHeadsetPanel(title, lines, buttons) {
    const pxHeight = 16 + 37 + lines.length * 31 + 10 + buttons.length * 46 + 24;
    const plane = BABYLON.MeshBuilder.CreatePlane("vrInfoPanel", { width: 0.5, height: pxHeight / 1000 }, scene);
    plane.billboardMode = BABYLON.Mesh.BILLBOARDMODE_ALL;
    const panelTex = BABYLON.GUI.AdvancedDynamicTexture.CreateForMesh(plane, 500, pxHeight);

    const panelBg = new BABYLON.GUI.Rectangle();
    panelBg.width = 1; panelBg.height = 1;
    panelBg.background = "#4108b4ee";
    panelBg.cornerRadius = 14;
    panelBg.thickness = 1.5;
    panelBg.color = "#6366f1";
    panelTex.addControl(panelBg);

    const panelStack = new BABYLON.GUI.StackPanel();
    panelStack.paddingTop = "16px";
    panelStack.paddingLeft = "16px";
    panelStack.paddingRight = "16px";
    panelStack.verticalAlignment = BABYLON.GUI.Control.VERTICAL_ALIGNMENT_TOP;
    panelBg.addControl(panelStack);

    const addLine = (text, color, size) => {
      const t = new BABYLON.GUI.TextBlock();
      t.text = text; t.color = color; t.fontSize = size;
      t.height = `${size + 12}px`;
      t.textHorizontalAlignment = BABYLON.GUI.Control.HORIZONTAL_ALIGNMENT_LEFT;
      panelStack.addControl(t);
    };
    addLine(title, "#a5b4fc", 25);
    lines.forEach(l => addLine(l, "#cbd5e1", 19));

    const gap = new BABYLON.GUI.Rectangle();
    gap.height = "10px"; gap.thickness = 0;
    panelStack.addControl(gap);

    buttons.forEach(({ label, onClick, bg = "#1e3a5f", hoverBg = "#2d5a8e", color = "white" }) => {
      const btn = BABYLON.GUI.Button.CreateSimpleButton(`vrBtn_${label}`, label);
      btn.width = "320px"; btn.height = "46px";
      btn.color = color; btn.fontSize = 19;
      btn.background = bg; btn.cornerRadius = 8; btn.paddingBottom = "7px";
      btn.onPointerEnterObservable.add(() => { btn.background = hoverBg; });
      btn.onPointerOutObservable.add(() => { btn.background = bg; });
      btn.onPointerClickObservable.add(() => onClick(btn));
      panelStack.addControl(btn);
    });
    return plane;
  }

  // The option after the current one in the model dropdown, wrapping around.
  function nextModelOption() {
    const selectEl = document.getElementById("model-select");
    if (!selectEl) return null;
    const opts = Array.from(selectEl.options).filter(o => o.value);
    if (opts.length < 2) return null;
    const i = opts.findIndex(o => o.value === selectEl.value);
    return opts[(i + 1) % opts.length];
  }

  // Loads one of the user's models into this scene and removes the old one.
  // The old model stays if loading fails (the error is thrown to the caller).
  async function replaceModel(filename) {
    const { data: { user } } = await supabaseClient.auth.getUser();
    if (!user) throw new Error("You are signed out. Log in again to switch models.");
    const url = await getModelUrl(user, filename);
    const oldRoot = getModelRoot();
    const newRoot = await importModel(scene, url, filename);
    if (oldRoot && oldRoot !== newRoot) oldRoot.dispose(false, true);
    scene._modelRoot = newRoot;
    const selectEl = document.getElementById("model-select");
    if (selectEl) selectEl.value = filename;
    shownModel = filename;
    return newRoot;
  }

  btnXR.onclick = async () => {
    if (!selectedSessionMode) return;

    if (twistObserver) { scene.onPointerObservable.remove(twistObserver); twistObserver = null; }
    disposeVROverlays();
    disposeARSession();
    if (xr) {
      try { await xr.baseExperience.exitXRAsync(); } catch {}
      xr.dispose(); xr = null;
    }

    const isVR = selectedSessionMode === "immersive-vr";
    // Passthrough on a headset: AR session, but controlled like VR with an in-world panel
    const isHeadsetAR = !isVR && IS_HEADSET;
    const usesHeadsetPanel = isVR || isHeadsetAR;
    let vrGroundMesh = null;

    try {
      const bgRoot = scene.getNodeByName("BackgroundHelper");
      if (isVR) {
        scene.clearColor = new BABYLON.Color4(0.4, 0.0, 0.6, 1.0);
        if (!bgRoot) {
          const env = scene.createDefaultEnvironment({ createGround: true, groundSize: 20, createSkybox: true, skyboxSize: 50 });
          vrGroundMesh = env && env.ground ? env.ground : null;
        } else {
          bgRoot.setEnabled(true);
          vrGroundMesh = scene.getMeshByName("BackgroundPlane") || null;
        }
        if (vrGroundMesh && !vrGroundMesh.physicsImpostor) {
          vrGroundMesh.physicsImpostor = new BABYLON.PhysicsImpostor(
            vrGroundMesh, BABYLON.PhysicsImpostor.BoxImpostor,
            { mass: 0, restitution: 0.3, friction: 1 }, scene
          );
        }
      } else {
        // Anything opaque behind the model (a VR skybox or colored background) hides the camera feed
        scene.clearColor = new BABYLON.Color4(0, 0, 0, 0);
        if (bgRoot) bgRoot.setEnabled(false);
      }

      xr = await BABYLON.WebXRDefaultExperience.CreateAsync(scene, {
        // The page has its own Enter button; Babylon's default one would start a session
        // that skips this setup.
        disableDefaultUI: true,
        disableTeleportation: !isVR,
      });

      // Features are enabled through the features manager so they are requested with the
      // session. The last argument (required = false) lets the session start on devices
      // that lack a feature.
      let latestHit = null;
      let hitTestFeature = null;
      if (!isVR && !isHeadsetAR) {
        try {
          hitTestFeature = xr.baseExperience.featuresManager.enableFeature(
            BABYLON.WebXRFeatureName.HIT_TEST, "latest", undefined, true, false
          );
          hitTestFeature.onHitTestResultObservable.add(r => { latestHit = r.length ? r[0] : null; });
        } catch (e) { console.warn("Hit-test unavailable:", e); }

        try {
          xr.baseExperience.featuresManager.enableFeature(
            BABYLON.WebXRFeatureName.LIGHT_ESTIMATION, "latest", {
              createDirectionalLightSource: true,
              setSceneEnvironmentTexture: false,
            }, true, false
          );
        } catch (e) { console.warn("Light estimation unavailable:", e); }

        // Shows the HTML AR controls on top of the camera view
        try {
          xr.baseExperience.featuresManager.enableFeature(
            BABYLON.WebXRFeatureName.DOM_OVERLAY, "latest", { element: "#xr-overlay" }, true, false
          );
        } catch (e) { console.warn("DOM overlay unavailable:", e); }
      }

      // Whether the running session granted a feature (assume yes on browsers that don't say)
      function sessionHasFeature(name) {
        const session = xr.baseExperience.sessionManager.session;
        const granted = session && session.enabledFeatures;
        return granted ? Array.from(granted).includes(name) : true;
      }

      if (usesHeadsetPanel) {
        try {
          xr.baseExperience.featuresManager.enableFeature(
            BABYLON.WebXRFeatureName.POINTER_SELECTION, "stable",
            { xrInput: xr.input, enablePointerSelectionOnAllControllers: true }
          );
        } catch (e) { console.warn("VR pointer selection unavailable:", e); }

        if (isVR) {
          try {
            xr.baseExperience.featuresManager.enableFeature(
              BABYLON.WebXRFeatureName.TELEPORTATION, "stable", {
                xrInput: xr.input,
                floorMeshes: vrGroundMesh ? [vrGroundMesh] : [],
              }
            );
          } catch (e) { console.warn("Teleportation unavailable:", e); }
        }

        try {
          // Optional (last arg false): headsets without hand tracking can still start the session
          xr.baseExperience.featuresManager.enableFeature(
            BABYLON.WebXRFeatureName.HAND_TRACKING, "latest", {
              xrInput: xr.input,
            }, true, false
          );
        } catch (e) { console.warn("Hand tracking unavailable:", e); }
      }

      let followObserver = null;
      let placeTapObserver = null;

      xr.baseExperience.onStateChangedObservable.add(state => {
        if (state === BABYLON.WebXRState.IN_XR) {
          if (xrInfo) xrInfo.classList.add("active");
          let mesh = getModelRoot();

          if (!mesh) {
            // Shouldn't happen (Enter stays disabled until a model loads), but never leave
            // the user in a session with no way out.
            setInfoText("Select a model first");
            xr.baseExperience.exitXRAsync().catch(() => {});
            return;
          }

          clearBehaviors(mesh);
          mesh.setEnabled(true);

          if (usesHeadsetPanel) {
            // ── HEADSET MODE (VR, or passthrough AR) ──
            const modelSize = isVR ? 1.0 : 0.5;
            normalizeModelSize(mesh, modelSize);

            function vrSpawnPositions() {
              const camPos = scene.activeCamera.position;
              const forward = scene.activeCamera.getForwardRay().direction;
              return {
                mesh: camPos.add(forward.scale(isVR ? 1.2 : 1.0)).add(new BABYLON.Vector3(0, isVR ? 0.1 : -0.2, 0)),
                panel: camPos.add(forward.scale(1.0)).add(new BABYLON.Vector3(-0.6, isVR ? 0.5 : 0.1, 0)),
              };
            }

            function attachGrabBehaviors(m) {
              // Attach now: controller models may still be loading, which would otherwise delay it
              m.addBehavior(new BABYLON.SixDofDragBehavior(), true);
              m.addBehavior(new BABYLON.MultiPointerScaleBehavior(), true);
            }

            const spawnPos = vrSpawnPositions();
            mesh.position = spawnPos.mesh;
            attachGrabBehaviors(mesh);

            // Right thumbstick X axis → rotate model around Y
            vrRotateObserver = scene.onBeforeRenderObservable.add(() => {
              xr.input.controllers.forEach(ctrl => {
                if (ctrl.inputSource.handedness !== "right") return;
                const mc = ctrl.motionController;
                if (!mc) return;
                const stick = mc.getComponentOfType("thumbstick") || mc.getComponentOfType("touchpad");
                if (stick && Math.abs(stick.axes.x) > 0.15) {
                  rotateMeshY(mesh, stick.axes.x * 0.025);
                }
              });
            });

            if (BABYLON.GUI) {
              let physicsEnabled = false;
              let physBtn = null;
              function setPhysics(on) {
                if (on) {
                  mesh.behaviors.filter(b => b instanceof BABYLON.SixDofDragBehavior)
                    .forEach(b => mesh.removeBehavior(b));
                  mesh.physicsImpostor = new BABYLON.PhysicsImpostor(
                    mesh, BABYLON.PhysicsImpostor.BoxImpostor,
                    { mass: 1, restitution: 0.6, friction: 0.4 }, scene
                  );
                } else {
                  if (mesh.physicsImpostor) { mesh.physicsImpostor.dispose(); mesh.physicsImpostor = null; }
                  mesh.addBehavior(new BABYLON.SixDofDragBehavior(), true);
                  mesh.position = vrSpawnPositions().mesh;
                }
                physicsEnabled = on;
                if (physBtn && physBtn.children[0]) physBtn.children[0].text = on ? "Disable Physics" : "Enable Physics";
              }

              const buttons = [
                { label: "Reset Position", onClick: () => {
                  const pos = vrSpawnPositions();
                  mesh.position = pos.mesh;
                  vrHelpPlane.position = pos.panel;
                  if (mesh.rotationQuaternion) mesh.rotationQuaternion = BABYLON.Quaternion.Identity();
                  else mesh.rotation = BABYLON.Vector3.Zero();
                  normalizeModelSize(mesh, modelSize);
                } },
                { label: "Scale +", onClick: () => mesh.scaling.scaleInPlace(1.25) },
                { label: "Scale -", onClick: () => mesh.scaling.scaleInPlace(0.8) },
                { label: "Rotate 45°", onClick: () => rotateMeshY(mesh, Math.PI / 4) },
              ];

              if (nextModelOption()) {
                let loading = false;
                buttons.push({ label: "Next Model", onClick: async (btn) => {
                  const next = nextModelOption();
                  if (loading || !next) return;
                  loading = true;
                  const label = btn.children[0];
                  if (label) label.text = "Loading…";
                  try {
                    if (physicsEnabled) setPhysics(false);
                    const pos = mesh.position.clone();
                    const newRoot = await replaceModel(next.value);
                    mesh = newRoot;
                    normalizeModelSize(mesh, modelSize);
                    mesh.position = pos;
                    attachGrabBehaviors(mesh);
                  } catch (e) { console.error("Model switch failed:", e); }
                  if (label) label.text = "Next Model";
                  loading = false;
                } });
              }

              if (isVR) {
                buttons.push({ label: "Enable Physics", bg: "#163316", hoverBg: "#1f4d1f", color: "#86efac",
                  onClick: (btn) => { physBtn = btn; setPhysics(!physicsEnabled); } });
              }

              buttons.push({ label: isVR ? "Exit VR" : "Exit Passthrough", bg: "#4c1d1d", hoverBg: "#7f1d1d", color: "#fca5a5",
                onClick: async () => { try { await xr.baseExperience.exitXRAsync(); } catch(e) {} } });

              const lines = ["Move: Grip & drag", "Rotate: Right stick", "Scale: Both grips"];
              if (isVR) lines.push("Teleport: Left stick");
              vrHelpPlane = createHeadsetPanel(isVR ? "VR Controls" : "Passthrough Controls", lines, buttons);
              vrHelpPlane.position = spawnPos.panel;
            }
          } else {
            // ── AR MODE ──
            const arExitEl = document.getElementById("ar-exit-btn");
            if (arExitEl) {
              arExitEl.style.display = "block";
              arExitEl.onclick = async () => {
                try { await xr.baseExperience.exitXRAsync(); } catch(e) {}
              };
            }

            normalizeModelSize(mesh, 0.3);
            let placed = false;
            let activePointerCount = 0;
            let activeMesh = mesh;

            // Placement reticle — cyan ring that previews the detected surface
            arReticle = BABYLON.MeshBuilder.CreateTorus("arReticle",
              { diameter: 0.28, thickness: 0.018, tessellation: 32 }, scene);
            arReticle.isPickable = false;
            arReticle.setEnabled(false);
            const reticleMat = new BABYLON.StandardMaterial("reticleMat", scene);
            reticleMat.emissiveColor = new BABYLON.Color3(0, 1, 0.9);
            reticleMat.disableLighting = true;
            arReticle.material = reticleMat;

            // --- AR Shadow Setup ---
            arLight = new BABYLON.DirectionalLight("arLight", new BABYLON.Vector3(-1, -2, -1), scene);
            arLight.position = new BABYLON.Vector3(0, 5, 0);
            arLight.intensity = 0.7;
            
            shadowGenerator = new BABYLON.ShadowGenerator(1024, arLight);
            shadowGenerator.useBlurExponentialShadowMap = true;
            shadowGenerator.blurKernel = 32;

            shadowPlane = BABYLON.MeshBuilder.CreatePlane("shadowPlane", { size: 10 }, scene);
            shadowPlane.rotation.x = Math.PI / 2; // Flat on the ground
            shadowPlane.receiveShadows = true;
            shadowPlane.isPickable = false;
            const shadowMat = new BABYLON.BackgroundMaterial("shadowMat", scene);
            shadowMat.primaryColor = BABYLON.Color3.Black();
            shadowMat.shadowOnly = true; // Makes the plane invisible except for shadows
            shadowMat.alpha = 0.5; // Adjust the darkness of the shadow
            shadowPlane.material = shadowMat;
            shadowPlane.setEnabled(false); // Hidden until model is placed

            // Automatically add all child meshes of the model to the shadow generator
            shadowGenerator.addShadowCaster(activeMesh, true);

            // Keep the shadow plane directly underneath the active mesh
            arShadowObserver = scene.onBeforeRenderObservable.add(() => {
              if (placed && activeMesh && shadowPlane) {
                shadowPlane.position.copyFrom(activeMesh.position);
              }
            });
            // -----------------------

            const arControlsEl = document.getElementById("ar-controls");
            const arSwitcherEl = document.getElementById("ar-model-switcher");
            const arModelListEl = document.getElementById("ar-model-list");

            // Populate in-XR model switcher from the DOM select options
            if (arModelListEl) {
              arModelListEl.innerHTML = "";
              const selectEl = document.getElementById("model-select");
              const opts = Array.from(selectEl.options).filter(o => o.value);
              if (opts.length > 1 && arSwitcherEl) {
                arSwitcherEl.style.display = "block";
                opts.forEach(opt => {
                  const chip = document.createElement("button");
                  chip.className = "ar-model-chip" + (opt.value === selectEl.value ? " active" : "");
                  chip.textContent = opt.textContent;
                  chip.onclick = async () => {
                    if (chip.disabled) return;
                    chip.disabled = true;
                    const origText = chip.textContent;
                    chip.textContent = "Loading…";
                    try {
                      const savedPos = activeMesh ? activeMesh.position.clone() : null;
                      const savedRot = activeMesh && activeMesh.rotationQuaternion ? activeMesh.rotationQuaternion.clone() : null;
                      const newRoot = await replaceModel(opt.value);
                      normalizeModelSize(newRoot, 0.3);
                      if (savedPos) newRoot.position.copyFrom(savedPos);
                      if (savedRot) newRoot.rotationQuaternion = savedRot;
                      activeMesh = newRoot;
                      if (placed) addDragBehavior(newRoot);
                      shadowGenerator.addShadowCaster(newRoot, true);
                      arModelListEl.querySelectorAll(".ar-model-chip").forEach(c => c.classList.remove("active"));
                      chip.classList.add("active");
                    } catch (e) {
                      console.error("AR model switch failed:", e);
                      setInfoText("Couldn't load that model");
                    } finally {
                      chip.disabled = false;
                      chip.textContent = origText;
                    }
                  };
                  arModelListEl.appendChild(chip);
                });
              }
            }

            // Two-finger pinch to scale + twist to rotate (when placed)
            // Pointer events made from XR touches carry their position in screenX/Y, not clientX/Y
            const pointerXY = e => (e.pointerType === "xr"
              ? { x: e.screenX, y: e.screenY }
              : { x: e.clientX, y: e.clientY });
            const twistPointers = new Map();
            let lastTwistAngle = null;
            let lastPinchDist = null;
            twistObserver = scene.onPointerObservable.add(evt => {
              const { type, event } = evt;
              const pid = event.pointerId;
              if (type === BABYLON.PointerEventTypes.POINTERDOWN) {
                twistPointers.set(pid, pointerXY(event));
                if (twistPointers.size < 2) { lastTwistAngle = null; lastPinchDist = null; }
              } else if (type === BABYLON.PointerEventTypes.POINTERUP || type === BABYLON.PointerEventTypes.POINTEROUT) {
                twistPointers.delete(pid);
                lastTwistAngle = null;
                lastPinchDist = null;
              } else if (type === BABYLON.PointerEventTypes.POINTERMOVE && twistPointers.size >= 2 && placed) {
                if (!activeMesh) return;
                twistPointers.set(pid, pointerXY(event));
                const [p1, p2] = [...twistPointers.values()];
                const dx = p2.x - p1.x, dy = p2.y - p1.y;
                const dist = Math.sqrt(dx * dx + dy * dy);
                if (lastPinchDist !== null && lastPinchDist > 1) {
                  const sf = dist / lastPinchDist;
                  if (sf > 0.85 && sf < 1.15) activeMesh.scaling.scaleInPlace(sf);
                }
                lastPinchDist = dist;
                const angle = Math.atan2(dy, dx);
                if (lastTwistAngle !== null) rotateMeshY(activeMesh, angle - lastTwistAngle);
                lastTwistAngle = angle;
              }
            });

            function setPlacementPhase(phase) {
              const hasHitTest = hitTestFeature && sessionHasFeature("hit-test");
              if (phase === "scanning")  setInfoText(hasHitTest ? "Move camera to scan a flat surface" : "Tap to place in front of camera");
              else if (phase === "ready") setInfoText("Surface found — tap to place");
              else if (phase === "placed") setInfoText("Drag • Pinch to scale • Rotate buttons");
            }

            // One-finger drag along the floor plane
            function addDragBehavior(m) {
              m.behaviors.filter(b => b instanceof BABYLON.PointerDragBehavior).forEach(b => m.removeBehavior(b));
              const drag = new BABYLON.PointerDragBehavior({ dragPlaneNormal: new BABYLON.Vector3(0, 1, 0) });
              drag.useObjectOrientationForDragging = false;
              m.addBehavior(drag);
            }

            function enterPlacementMode() {
              placed = false;
              activePointerCount = 0;
              if (activeMesh) activeMesh.behaviors.filter(b => b instanceof BABYLON.PointerDragBehavior).forEach(b => activeMesh.removeBehavior(b));
              if (placementGuide) placementGuide.classList.add("active");
              if (instrAutoHideTimer) { clearTimeout(instrAutoHideTimer); instrAutoHideTimer = null; }
              if (arControlsEl) arControlsEl.style.display = "none";
              const arInstrEl2 = document.getElementById("ar-instructions");
              if (arInstrEl2) arInstrEl2.style.display = "none";
              const arInfoBtnEl = document.getElementById("ar-info-btn");
              if (arInfoBtnEl) arInfoBtnEl.style.display = "none";
              arReticle.setEnabled(false);
              if (shadowPlane) shadowPlane.setEnabled(false);
              setPlacementPhase("scanning");

              if (!followObserver) {
                followObserver = scene.onBeforeRenderObservable.add(() => {
                  if (placed || !activeMesh) return;
                  if (latestHit) {
                    const tmpQ = new BABYLON.Quaternion();
                    const tmpP = new BABYLON.Vector3();
                    latestHit.transformationMatrix.decompose(new BABYLON.Vector3(), tmpQ, tmpP);
                    activeMesh.position.copyFrom(tmpP);
                    if (!activeMesh.rotationQuaternion) activeMesh.rotationQuaternion = BABYLON.Quaternion.Identity();
                    activeMesh.rotationQuaternion.copyFrom(tmpQ);
                    arReticle.position.copyFrom(tmpP);
                    arReticle.setEnabled(true);
                    setPlacementPhase("ready");
                  } else {
                    arReticle.setEnabled(false);
                    setPlacementPhase("scanning");
                  }
                });
              }
            }

            function enterInteractionMode() {
              if (!activeMesh) return;
              if (latestHit) {
                if (!activeMesh.rotationQuaternion) activeMesh.rotationQuaternion = BABYLON.Quaternion.Identity();
                latestHit.transformationMatrix.decompose(new BABYLON.Vector3(), activeMesh.rotationQuaternion, activeMesh.position);
              } else if (activeMesh.position.lengthSquared() < 0.001) {
                const fwd = scene.activeCamera.getForwardRay().direction;
                activeMesh.position = scene.activeCamera.position.add(fwd.scale(1.5));
              }

              placed = true;
              if (followObserver) { scene.onBeforeRenderObservable.remove(followObserver); followObserver = null; }
              arReticle.setEnabled(false);

              addDragBehavior(activeMesh);

              if (placementGuide) placementGuide.classList.remove("active");
              if (arControlsEl) arControlsEl.style.display = "block";
              const arInstrEl2 = document.getElementById("ar-instructions");
              if (arInstrEl2) {
                arInstrEl2.style.display = "block";
                if (instrAutoHideTimer) clearTimeout(instrAutoHideTimer);
                instrAutoHideTimer = setTimeout(() => { arInstrEl2.style.display = "none"; instrAutoHideTimer = null; }, 8000);
              }
              const arInfoBtnEl = document.getElementById("ar-info-btn");
              if (arInfoBtnEl) arInfoBtnEl.style.display = "flex";
              if (shadowPlane) shadowPlane.setEnabled(true);
              setPlacementPhase("placed");
            }

            // Tap detection — canvas.click does NOT fire in WebXR
            placeTapObserver = scene.onPointerObservable.add(evt => {
              if (evt.type === BABYLON.PointerEventTypes.POINTERDOWN) {
                activePointerCount++;
              } else if (evt.type === BABYLON.PointerEventTypes.POINTERUP) {
                activePointerCount = Math.max(0, activePointerCount - 1);
                if (!placed && activePointerCount === 0) enterInteractionMode();
              }
            });

            // Dedicated rotate/scale/reposition buttons (DOM overlay)
            const rotateDelta = Math.PI / 12;
            const elRL = document.getElementById("ar-rotate-left");
            const elRR = document.getElementById("ar-rotate-right");
            const elSU = document.getElementById("ar-scale-up");
            const elSD = document.getElementById("ar-scale-down");
            const elRP = document.getElementById("ar-reposition-btn");
            if (elRL) elRL.onclick = () => { if (activeMesh) rotateMeshY(activeMesh, -rotateDelta); };
            if (elRR) elRR.onclick = () => { if (activeMesh) rotateMeshY(activeMesh, rotateDelta); };
            if (elSU) elSU.onclick = () => { if (activeMesh) activeMesh.scaling.scaleInPlace(1.25); };
            if (elSD) elSD.onclick = () => { if (activeMesh) activeMesh.scaling.scaleInPlace(0.8); };
            if (elRP) elRP.onclick = () => { if (placed) enterPlacementMode(); };

            const elReset = document.getElementById("ar-reset-btn");
            const elInstrClose = document.getElementById("ar-instr-close");
            const elInfoBtn = document.getElementById("ar-info-btn");

            if (elReset) elReset.onclick = () => {
              if (!activeMesh) return;
              const cam = scene.activeCamera;
              const fwd = cam.getForwardRay().direction;
              activeMesh.position = cam.position.add(fwd.scale(1.5));
            };

            function showInstructions() {
              const panel = document.getElementById("ar-instructions");
              if (!panel) return;
              panel.style.display = "block";
              if (instrAutoHideTimer) clearTimeout(instrAutoHideTimer);
              instrAutoHideTimer = setTimeout(() => { panel.style.display = "none"; instrAutoHideTimer = null; }, 8000);
            }

            if (elInstrClose) elInstrClose.onclick = () => {
              if (instrAutoHideTimer) { clearTimeout(instrAutoHideTimer); instrAutoHideTimer = null; }
              const panel = document.getElementById("ar-instructions");
              if (panel) panel.style.display = "none";
            };
            if (elInfoBtn) elInfoBtn.onclick = showInstructions;

            enterPlacementMode();
          }

        } else {
          // Session ending — tear down all per-session observers
          // Drop drag/scale behaviors so the next session starts clean
          const root = getModelRoot();
          if (root) clearBehaviors(root);
          if (followObserver) { scene.onBeforeRenderObservable.remove(followObserver); followObserver = null; }
          if (placeTapObserver) { scene.onPointerObservable.remove(placeTapObserver); placeTapObserver = null; }
          if (twistObserver) { scene.onPointerObservable.remove(twistObserver); twistObserver = null; }
          if (usesHeadsetPanel) disposeVROverlays(); else disposeARSession();
          if (xrInfo) xrInfo.classList.remove("active");
          if (placementGuide) placementGuide.classList.remove("active");
          if (isVR) scene.clearColor = new BABYLON.Color4(0.4, 0.0, 0.6, 1.0);
        }
      });

      // Phone AR uses "local" — phones don't support "local-floor" for AR sessions
      const refSpace = usesHeadsetPanel ? "local-floor" : "local";
      await xr.baseExperience.enterXRAsync(selectedSessionMode, refSpace);
    } catch (err) {
      console.error("XR failed:", err);
      alert("XR could not start: " + (err.message || String(err)));
    }
  };
}

// ==============================
//  SUPABASE AUTH  STORAGE
// ==============================

async function checkUser() {
  const { data: { user } } = await supabaseClient.auth.getUser();
  const authBox = document.getElementById("auth-box");
  const uploadBtn = document.getElementById("upload-model");
  const logoutBtn = document.getElementById("logout-btn");
  const settingsBtn = document.getElementById("settings-btn");
  const modeBtn = document.getElementById("xr-mode-btn");

  if (user) {
    if (authBox) authBox.style.display = "none";
    if (uploadBtn) uploadBtn.disabled = false;
    if (logoutBtn) logoutBtn.style.display = "inline-block";
    if (settingsBtn) settingsBtn.disabled = false;

    // Offer VR/AR only where this browser can open at least one of them
    await xrSupportReady;
    if (modeBtn) modeBtn.style.display = anyXRSupported() ? "inline-block" : "none";
    if (!selectedSessionMode && anyXRSupported() && document.getElementById("xr-mode-modal")) {
      showXRModeModal();
    }

    await loadModelList(user);
  } else {
    if (authBox) authBox.style.display = "block";
    if (uploadBtn) uploadBtn.disabled = true;
    if (logoutBtn) logoutBtn.style.display = "none";
    if (settingsBtn) settingsBtn.disabled = true;
    if (modeBtn) modeBtn.style.display = "none";

    selectedSessionMode = null;
    updateXRButton();
  }
}

// LOGIN (WORKS)
addClick("login-btn", async () => {
  const email = document.getElementById("email").value;
  const password = document.getElementById("password").value;
  if (!email || !password) return alert("Enter email and password");

  const { data, error } = await supabaseClient.auth.signInWithPassword({ email, password });
  if (error) {
    alert("Login failed: Invalid email or password.");
    return;
  }
  if (data.user) {
    alert("Logged in successfully.");
    await checkUser();
  }
});

// SIGNUP (WORKS)
addClick("signup-btn", async () => {
  const email = document.getElementById("email").value;
  const password = document.getElementById("password").value;
  if (!email || !password) return alert("Enter email and password");

  const { data, error } = await supabaseClient.auth.signUp({ email, password });
  if (error) {
    alert("Signup failed: " + error.message);
    return;
  }
  if (data.user) {
    alert("Account created. Check your email for confirmation.");
  }
});

// SETTINGS PAGE NAVIGATION
addClick("settings-btn", () => {
  window.location.href = "settings.html";
});

// RESET PASSWORD (from Settings page)
addClick("resetPwdBtn", async () => {
  const { data: { user } } = await supabaseClient.auth.getUser();
  if (!user) {
    alert("You must be logged in to perform this action.");
    window.location.href = "index.html";
    return;
  }
  if (!confirm("This will send a password reset link to your email. Are you sure?")) return;

  const { error } = await supabaseClient.auth.resetPasswordForEmail(user.email, {
    redirectTo: new URL("reset-password.html", window.location.href).href,
  });
  if (error) return alert("Error sending reset email: " + error.message);
  alert("Password reset email sent! Please check your inbox.");
});

// DELETE ACCOUNT (from Settings page)
// Deleting the login itself needs admin rights, so the "delete-account" Edge Function
// (supabase/functions/delete-account) removes the user's models and then the user.
addClick("deleteAcctBtn", async () => {
  if (!confirm("Are you sure you want to delete your account? This will delete all your uploaded models and cannot be undone.")) return;

  const { data: { user } } = await supabaseClient.auth.getUser();
  if (!user) {
    alert("You must be logged in to perform this action.");
    window.location.href = "index.html";
    return;
  }

  const { error } = await supabaseClient.functions.invoke("delete-account", { method: "POST" });
  if (error) {
    alert("Your account could not be deleted: " + (error.message || error) + "\nNothing was signed out. Please try again later.");
    return;
  }

  await supabaseClient.auth.signOut();
  alert("Your account and all your models have been deleted.");
  window.location.href = "index.html";
});

// FORGOT PASSWORD (SEND EMAIL)
addClick("forgot-password-btn", async () => {
  const email = document.getElementById("email").value;
  if (!email) return alert("Please enter your email address in the box above.");

  const { error } = await supabaseClient.auth.resetPasswordForEmail(email, {
    redirectTo: new URL("reset-password.html", window.location.href).href,
  });
  if (error) return alert("Error: " + error.message);
  alert("Password reset email sent! Check your inbox.");
});

// UPDATE PASSWORD (FROM RESET PAGE)
addClick("update-password-btn", async () => {
  const password = document.getElementById("new-password").value;
  const confirmPassword = document.getElementById("confirm-password").value;
  if (!password) return alert("Enter a new password.");
  if (password !== confirmPassword) return alert("Passwords do not match.");

  const { error } = await supabaseClient.auth.updateUser({ password });
  if (error) return alert("Error updating password: " + error.message);
  
  alert("Password updated successfully! You can now login.");
  window.location.href = "index.html";
});

// LOGOUT (WORKS)
addClick("logout-btn", async () => {
  await supabaseClient.auth.signOut();
  document.getElementById("model-select").innerHTML = '<option disabled selected value="">SELECT A MODEL</option>';
  // Clear the current model from the viewer
  shownModel = "";
  await showScene(await createScene(engine, canvas));
  await checkUser();
});

const MODEL_EXTENSIONS = /\.(glb|gltf|obj)$/i;

// All file names in the user's folder (the storage API returns at most `limit` per call)
async function listUserFiles(user) {
  const names = [];
  const limit = 100;
  for (let offset = 0; ; offset += limit) {
    const { data, error } = await supabaseClient.storage.from(BUCKET)
      .list(`${user.id}`, { limit, offset, sortBy: { column: "name", order: "asc" } });
    if (error) throw error;
    data.forEach(item => names.push(item.name));
    if (data.length < limit) return names;
  }
}

// LOAD USER'S MODELS
async function loadModelList(user) {
  const select = document.getElementById("model-select");
  if (!select) return;

  const current = select.value;
  let names;
  try {
    names = await listUserFiles(user);
  } catch (error) {
    return console.error(error);
  }
  select.innerHTML = '<option disabled selected value="">SELECT A MODEL</option>';
  names.forEach(name => {
    if (!MODEL_EXTENSIONS.test(name)) return;
    const opt = document.createElement("option");
    opt.value = name;
    opt.textContent = name.replace(/\.[^/.]+$/, "");
    select.appendChild(opt);
  });
  if (current && names.includes(current)) select.value = current;
}

// Storage keys and URLs break on characters like # ? % and some unicode
function safeFileName(name) {
  return name.replace(/[^A-Za-z0-9._\- ()]/g, "_");
}

// UPLOAD MODEL
addClick("upload-model", async () => {
  const { data: { user } } = await supabaseClient.auth.getUser();
  if (!user) return alert("Please login first.");

  const input = document.createElement("input");
  input.type = "file";
  // .fbx isn't supported by Babylon.js. A .gltf must have its textures and buffers
  // embedded, because only one file is uploaded; .glb always works.
  input.accept = ".glb,.gltf,.obj";
  input.onchange = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    if (!MODEL_EXTENSIONS.test(file.name)) {
      return alert("Please choose a .glb, .gltf or .obj file. (.glb works best.)");
    }

    const name = safeFileName(file.name);
    const exists = Array.from(document.getElementById("model-select")?.options || []).some(o => o.value === name);
    if (exists && !confirm(`You already have a model named ${name}. Replace it?`)) return;

    const path = `${user.id}/${name}`;
    const { error } = await supabaseClient.storage.from(BUCKET).upload(path, file, { upsert: exists });
    if (error) return alert("Upload failed: " + error.message);
    alert(`Uploaded ${name}`);
    await loadModelList(user);
  };
  input.click();
});

// Makes `scene` the one being shown, then disposes the previous scene
async function showScene(scene) {
  const old = currentScene;
  engine.stopRenderLoop();
  currentScene = scene;
  await setupXR(scene);
  setupViewerControls(scene);
  engine.runRenderLoop(() => currentScene.render());
  if (old && old !== scene) old.dispose();
  updateXRButton();
}

// SELECT MODEL TO LOAD
// The new model loads into a new scene first; the old one stays on screen until it's ready,
// and stays if loading fails.
const modelSelect = document.getElementById("model-select");
let shownModel = "";
if (modelSelect) {
  modelSelect.onchange = async (e) => {
    const filename = e.target.value;
    modelSelect.disabled = true;
    try {
      const { data: { user } } = await supabaseClient.auth.getUser();
      if (!user) throw new Error("you are signed out. Please log in again");
      const url = await getModelUrl(user, filename);
      await showScene(await createScene(engine, canvas, { url, filename }));
      shownModel = filename;
    } catch (err) {
      console.error("Model load failed:", err);
      alert(`Couldn't load ${filename}: ${err.message || err}`);
      modelSelect.value = shownModel;
    } finally {
      modelSelect.disabled = false;
    }
  };
}

// ==============================
//  VIEWER CONTROLS (zoom + reset)
// ==============================
function setupViewerControls(scene) {
  const zoomSlider = document.getElementById("zoom-slider");
  if (!zoomSlider || !scene.activeCamera) return;
  const cam = scene.activeCamera;

  cam.lowerRadiusLimit = 1;
  cam.upperRadiusLimit = 20;
  zoomSlider.value = cam.radius;

  cam.onViewMatrixChangedObservable.add(() => {
    zoomSlider.value = cam.radius;
  });

  zoomSlider.oninput = () => {
    if (scene.activeCamera) scene.activeCamera.radius = parseFloat(zoomSlider.value);
  };

  const step = 1.5;
  const zoomIn = document.getElementById("zoom-in-btn");
  const zoomOut = document.getElementById("zoom-out-btn");
  if (zoomIn) zoomIn.onclick = () => {
    const v = Math.max(1, parseFloat(zoomSlider.value) - step);
    zoomSlider.value = v;
    if (scene.activeCamera) scene.activeCamera.radius = v;
  };
  if (zoomOut) zoomOut.onclick = () => {
    const v = Math.min(20, parseFloat(zoomSlider.value) + step);
    zoomSlider.value = v;
    if (scene.activeCamera) scene.activeCamera.radius = v;
  };

  const resetBtn = document.getElementById("reset-view-btn");
  if (resetBtn) resetBtn.onclick = () => {
    const c = scene.activeCamera;
    if (!c) return;
    c.alpha = Math.PI / 2;
    c.beta = Math.PI / 3;
    c.radius = 5;
    c.target = BABYLON.Vector3.Zero();
    zoomSlider.value = 5;
  };
}

// ==============================
//  MAIN INITIALIZATION
// ==============================
(async function main() {
  if (canvas) {
    engine = new BABYLON.Engine(canvas, true, { xrCompatible: true });
    await showScene(await createScene(engine, canvas));
    window.addEventListener("resize", () => engine.resize());
  }

  // Listen for auth state changes (specifically for password recovery flow)
  supabaseClient.auth.onAuthStateChange(async (event, session) => {
    if (event === "PASSWORD_RECOVERY") {
      // Safety: If the recovery link redirects to root/index, force move to reset page
      if (!window.location.href.includes("reset-password.html")) {
        window.location.href = "reset-password.html";
      }
    }
  });

  await checkUser();
})();