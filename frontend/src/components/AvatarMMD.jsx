import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { MMDLoader } from 'three/examples/jsm/loaders/MMDLoader.js';

/**
 * Anime character rendered from an MMD (PMX) model.
 *
 * PMX carries the pieces a talking character needs — vowel mouth morphs
 * (あ/い/う/え/お), blink morphs, expression morphs and a full skeleton — so the
 * face can actually move rather than sitting still.
 *
 * The mouth is driven by the assistant's own audio, so the lips follow whatever
 * is really being said.
 */

export const MMD_CHARACTERS = [
  { id: 'evelyn', name: 'Amarya', gender: 'female', file: '/characters/evelyn/model.pmx' },
];

/**
 * MMD morph names are Japanese. Several spellings exist in the wild, so each
 * slot lists the candidates and whichever the model actually has is used.
 */
const MORPH_CANDIDATES = {
  a: ['あ', 'a', 'A'],
  i: ['い', 'i', 'I'],
  u: ['う', 'u', 'U'],
  e: ['え', 'e', 'E'],
  o: ['お', 'o', 'O'],
  blink: ['まばたき', 'blink', 'Blink'],
  // Eyes.
  smile: ['笑い', 'にこり', 'smile', 'Smile', '喜び'],        // smiling eyes
  surprise: ['びっくり右', 'びっくり左', 'surprised'],
  narrow: ['じと目', 'narrow'],
  sad: ['悲しむ', 'sad'],
  soft: ['眼角下'],                                          // gentle, lowered eye corners
  wink: ['ウィンク', 'ウィンク右'],
  // Brows.
  browUp: ['上', '眉上', 'brow_up'],
  browDown: ['下'],
  browSad: ['悲しい'],
  browTroubled: ['困る'],
  browSerious: ['真面目'],
  // Mouth.
  mouthUp: ['口角上げ', '口角上げ左', 'mouth_up'],
  mouthDown: ['口角下げ', '口角下げ左'],
  smirk: ['にやり'],
  wa: ['ワ'],                                                // a wide, bright open mouth
};

/* Slots that are a pair on this kind of model: both are driven together. The
   surprise used to widen one eye only - the first name in its list. */
const PAIRED = new Set(['surprise']);

/**
 * Faces, blended toward rather than switched to. Each is a mix, because one
 * morph at full strength reads as a mask.
 *
 * The state faces (idle, listening, thinking, speaking) are the base; the
 * mood of what she is saying (utils/faceMood.js) is laid over them while she
 * says it and for a few seconds after. The old presets were all a little
 * smile at different strengths, which is why every line wore the same face.
 */
const EXPRESSIONS = {
  idle:       { smile: 0.22, mouthUp: 0.22, soft: 0.18 },
  listening:  { smile: 0.18, mouthUp: 0.30, browUp: 0.30, soft: 0.10 },
  thinking:   { narrow: 0.30, browSerious: 0.45, browDown: 0.15, mouthDown: 0.10 },
  speaking:   { smile: 0.25, mouthUp: 0.30, browUp: 0.12 },
  // Moods.
  warm:       { smile: 0.62, mouthUp: 0.60, soft: 0.40, browUp: 0.18 },
  joyful:     { smile: 0.95, mouthUp: 0.85, browUp: 0.45, wa: 0.25 },
  playful:    { smile: 0.55, smirk: 0.75, browUp: 0.30, mouthUp: 0.35 },
  curious:    { browUp: 0.80, surprise: 0.22, mouthUp: 0.15 },
  surprised:  { surprise: 0.90, browUp: 1.00, wa: 0.30 },
  thoughtful: { narrow: 0.35, browSerious: 0.55, smirk: 0.15 },
  sad:        { sad: 0.80, browSad: 0.90, mouthDown: 0.75 },
  apologetic: { browTroubled: 0.85, sad: 0.35, mouthDown: 0.40, soft: 0.30 },
  neutral:    {},
};
const EXPRESSION_KEYS = ['smile', 'surprise', 'narrow', 'sad', 'soft', 'browUp', 'browDown', 'browSad',
  'browTroubled', 'browSerious', 'mouthUp', 'mouthDown', 'smirk', 'wa'];

/* Small changes while nothing is being said, so the face is never frozen:
   a held smile, a curious lift of the brows, a pleased smirk, a soft look. */
const IDLE_FLICKERS = [
  { smile: 0.55, mouthUp: 0.45, soft: 0.35 },
  { browUp: 0.45, mouthUp: 0.20 },
  { smirk: 0.45, smile: 0.30 },
  { soft: 0.55, smile: 0.35, browSad: 0.10 },
];

const VOWELS = ['a', 'i', 'u', 'e', 'o'];

/**
 * Idle-motion model.
 *
 * Plain sine waves read as mechanical, because a standing person does not
 * oscillate: they breathe asymmetrically, drift on noise, and periodically
 * shift their weight from one leg to the other. These three behaviours layered
 * together are what makes a character look alive while doing nothing.
 */

/** Deterministic 1-D value noise, so micro-motion never repeats visibly. */
const noiseAt = (i) => {
  const x = Math.sin(i * 127.1) * 43758.5453;
  return (x - Math.floor(x)) * 2 - 1;
};
const smoothNoise = (t) => {
  const i = Math.floor(t);
  const f = t - i;
  const eased = f * f * (3 - 2 * f);
  return noiseAt(i) * (1 - eased) + noiseAt(i + 1) * eased;
};
/** Two octaves is enough to look organic without looking jittery. */
const fractalNoise = (t, octaves = 2) => {
  let sum = 0;
  let amplitude = 1;
  let frequency = 1;
  let total = 0;
  for (let n = 0; n < octaves; n += 1) {
    sum += smoothNoise(t * frequency) * amplitude;
    total += amplitude;
    amplitude *= 0.5;
    frequency *= 2.07;
  }
  return total > 0 ? sum / total : 0;
};

/** Breath: inhale over the first 38% of the cycle, exhale slower over the rest. */
const breathCurve = (phase) => {
  const t = phase - Math.floor(phase);
  const inhale = 0.38;
  if (t < inhale) {
    const p = t / inhale;
    return p * p * (3 - 2 * p);
  }
  const p = (t - inhale) / (1 - inhale);
  return 1 - (p * p * (3 - 2 * p)) ** 0.85;
};

const smoothstep01 = (v) => {
  const t = Math.min(1, Math.max(0, v));
  return t * t * (3 - 2 * t);
};

/** Rotation/offset amplitudes, in radians and model units. */
const MOTION = {
  breathChest: 0.0135,
  breathUpperChest: 0.009,
  breathNeckCounter: 0.0055,
  breathShoulder: 0.011,
  swayHipRoll: 0.019,
  swayHipYaw: 0.011,
  swayChestCounter: 0.012,
  postureHipRoll: 0.028,
  postureChestRoll: 0.017,
  postureHeadRoll: 0.021,
  microHead: 0.016,
  microShoulder: 0.008,
};

const AvatarMMD = ({
  characterId = 'evelyn',
  /** Audio node carrying the assistant's speech. */
  speechSource = null,
  speechContext = null,
  isSpeaking = false,
  isListening = false,
  isThinking = false,
  /** The mood of what she is saying (utils/faceMood.js). */
  mood = 'neutral',
  className = '',
}) => {
  const mountRef = useRef(null);
  const [status, setStatus] = useState('loading');
  const [error, setError] = useState('');

  const sceneRef = useRef({
    renderer: null, scene: null, camera: null, clock: null,
    mesh: null, morphs: {}, bones: {}, frameId: null, refit: null,
  });
  const analyserRef = useRef(null);
  const loudnessRef = useRef(0);
  // Where the camera sits around the character, and whether the eyes follow
  // the pointer. Kept in refs because the render loop reads them every frame.
  const orbitRef = useRef({ yaw: 0, pitch: 0, distanceScale: 1 });
  const pointerRef = useRef({ x: 0, y: 0 });
  const [viewLocked, setViewLocked] = useState(true);
  // The keyboard handler is mounted once and would otherwise close over the
  // value viewLocked had at mount, which is not the value it has when a key
  // is pressed.
  const viewLockedRef = useRef(true);
  // Off by default: the head turning to follow the cursor was distracting
  // rather than lifelike. The button stays, so it can be turned back on.
  /* Whether she holds the way she is facing.
   *
   * VIEW LOCKED stops the camera being dragged and does nothing about her
   * own movement, so pressing FRONT put the camera in front of somebody who
   * then kept turning away from it. Reported as "I want front" and "she
   * rotates while answering", which is the same sentence twice.
   *
   * What turns her is noise-driven yaw that scales with how animated she
   * is: about five degrees of head wander and a couple of degrees of hip
   * yaw, both at their strongest while speaking - which is exactly when
   * somebody is watching her face.
   *
   * Held by default. Breathing, blinking, gesture and expression are
   * untouched; only the turning stops, so she is still alive and still
   * facing you. */
  const [holdFacing, setHoldFacing] = useState(true);
  const holdFacingRef = useRef(true);

  const [eyesTracking, setEyesTracking] = useState(false);
  const eyesTrackingRef = useRef(false);
  const stateRef = useRef({ isSpeaking, isListening, isThinking });
  // The mood, and when it was last set: it is held a few seconds after the
  // line ends, so the face finishes the thought instead of dropping at once.
  const moodRef = useRef({ mood: 'neutral', at: 0 });
  useEffect(() => { moodRef.current = { mood, at: performance.now() }; }, [mood]);

  useEffect(() => {
    stateRef.current = { isSpeaking, isListening, isThinking };
  }, [isSpeaking, isListening, isThinking]);

  useEffect(() => { eyesTrackingRef.current = eyesTracking; }, [eyesTracking]);
  useEffect(() => { holdFacingRef.current = holdFacing; }, [holdFacing]);
  useEffect(() => { viewLockedRef.current = viewLocked; }, [viewLocked]);

  // ── Scene ──────────────────────────────────────────────────────────────
  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return undefined;

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 200);
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    // Without tone mapping the toon shading came out grey and washed out.
    // Neutral keeps the flat anime colour intact while the exposure lift
    // gives the character the brightness it is drawn to have.
    renderer.toneMapping = THREE.NeutralToneMapping;
    renderer.toneMappingExposure = 1.35;
    // setSize is called below with updateStyle = false, which sets the
    // drawing buffer and deliberately leaves the CSS alone. That only works
    // if the CSS makes the canvas fill its container — without it the element
    // laid out at its buffer size instead, so at a device pixel ratio above 1
    // it was wider than the panel holding it: measured 1047px inside an 838px
    // parent, 209px of it clipped off the right. The character is dead centre
    // of what is drawn, so clipping only the right edge is exactly what made
    // her sit right of centre on screen.
    Object.assign(renderer.domElement.style, {
      display: 'block', width: '100%', height: '100%',
    });
    mount.appendChild(renderer.domElement);

    // MMD toon materials want generous, shaped light rather than a PBR rig.
    // The rim light matters most: it traces the silhouette and lifts the
    // character off a dark background instead of letting it sink in.
    const key = new THREE.DirectionalLight(0xfff4ec, 1.65);
    key.position.set(0.7, 1.5, 1.8);
    const fill = new THREE.DirectionalLight(0xbfd8ff, 0.7);
    fill.position.set(-1.5, 0.7, 0.9);
    const rim = new THREE.DirectionalLight(0xffd9e6, 1.5);
    rim.position.set(-0.6, 1.2, -2.2);
    const bounce = new THREE.DirectionalLight(0x9fc6ff, 0.35);
    bounce.position.set(0, -1.5, 0.8);
    scene.add(key, fill, rim, bounce, new THREE.AmbientLight(0xffffff, 0.95));

    Object.assign(sceneRef.current, { renderer, scene, camera, clock: new THREE.Clock() });

    /* Put the camera where the orbit says, and never quietly decline to.
     *
     * This used to live inside resize(), behind two conditions: a non-zero
     * panel size, and a framedHeight that is only set once a model has
     * finished loading and its spine bone has been found. If either was
     * missing the whole block was skipped in silence - the camera stayed at
     * the origin it was constructed at, and every later attempt to move it
     * did nothing at all. Turning the view, from the buttons or from A and D,
     * goes through here; both would appear dead, which is exactly what they
     * were reported doing.
     *
     * Nothing here can now do nothing. Without a measured framing it falls
     * back to one that suits a human-sized model, which is wrong by a little
     * rather than absent entirely - and the moment the real numbers arrive
     * the next call uses them. */
    const place = () => {
      const handles = sceneRef.current;
      const fov = (camera.fov * Math.PI) / 180;
      // 12 units is a person from the waist up at this field of view; the real
      // value replaces it as soon as the model is measured.
      const framedHeight = handles.framedHeight || 12;
      const aimHeight = handles.aimHeight ?? 8;
      const byHeight = (framedHeight / 2) / Math.tan(fov / 2);
      const byWidth = (framedHeight * 0.42 / 2) / (Math.tan(fov / 2) * (camera.aspect || 1));
      const radius = Math.max(byHeight, byWidth) * orbitRef.current.distanceScale;
      const { yaw, pitch } = orbitRef.current;
      camera.position.set(
        Math.sin(yaw) * Math.cos(pitch) * radius,
        aimHeight + Math.sin(pitch) * radius,
        Math.cos(yaw) * Math.cos(pitch) * radius,
      );
      camera.lookAt(0, aimHeight, 0);
      camera.updateProjectionMatrix();
    };

    const resize = () => {
      const { clientWidth: w, clientHeight: h } = mount;
      // A zero-sized panel is a reason not to resize the canvas. It is not a
      // reason to leave the camera where it was.
      if (w && h) {
        renderer.setSize(w, h, false);
        camera.aspect = w / h;
      }
      place();
    };
    sceneRef.current.place = place;
    sceneRef.current.refit = resize;
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(mount);

    return () => {
      observer.disconnect();
      const handles = sceneRef.current;
      if (handles.frameId) cancelAnimationFrame(handles.frameId);
      renderer.dispose();
      // Released, not just dropped: a browser keeps about sixteen of these,
      // and switching characters back and forth used to use them all up -
      // after which a new one drew nothing at all.
      try { renderer.forceContextLoss(); } catch { /* already gone */ }
      if (renderer.domElement.parentNode === mount) mount.removeChild(renderer.domElement);
    };
  }, []);

  // ── Load the character ─────────────────────────────────────────────────
  useEffect(() => {
    const handles = sceneRef.current;
    if (!handles.scene) return undefined;

    const chosen = MMD_CHARACTERS.find((c) => c.id === characterId) || MMD_CHARACTERS[0];
    let disposed = false;
    setStatus('loading');
    setError('');

    if (handles.mesh) {
      handles.scene.remove(handles.mesh);
      handles.mesh = null;
    }

    // Textures sit beside the model under the exact names the PMX asks for,
    // in their original formats, so the loader resolves them on its own.
    //
    // The reveal used to wait two animation frames and hope the textures had
    // arrived. They had not: the mesh appeared first and each texture landed
    // on it afterwards, which is why she assembled in pieces instead of
    // appearing whole. A LoadingManager says exactly when every file is in,
    // so that is what the reveal waits for now.
    const manager = new THREE.LoadingManager();
    manager.setURLModifier((url) => url.replace(/\\/g, '/'));
    let revealTimer = null;

    let failed = 0;
    const reveal = () => {
      if (disposed || revealTimer === 'done') return;
      revealTimer = 'done';
      if (!handles.mesh) {
        setError('Amarya could not be loaded - her files did not arrive. Close Speak and open it again.');
        setStatus('error');
        return;
      }
      if (failed > 0 && handles.mesh?.material) {
        const mats = Array.isArray(handles.mesh.material) ? handles.mesh.material : [handles.mesh.material];
        mats.forEach((m) => {
          if (m && (!m.map || !m.map.image)) {
            if (!m.color || (m.color.r === 1 && m.color.g === 1 && m.color.b === 1)) {
              m.color = new THREE.Color(0xf6dfd4);
            }
            m.needsUpdate = true;
          }
        });
      }
      // One frame after the last texture, so the first thing shown is a
      // fully painted character rather than the frame that uploads them.
      requestAnimationFrame(() => { if (!disposed) setStatus('ready'); });
    };

    manager.onLoad = reveal;
    // A file the PMX names but that is not on disk is worth recording, and it
    // does not stop the rest: three's LoadingManager still calls onLoad once
    // every item has either loaded or failed. This used to call reveal() here
    // as well, which showed her the moment any one texture failed while the
    // others were still arriving - assembling in pieces from the other end.
    manager.onError = (url) => {
      failed += 1;
      console.warn('[AvatarMMD] missing asset, continuing without it:', url);
    };

    // And if something neither loads nor errors, she would stay hidden for
    // ever. After twenty seconds, show whatever did arrive.
    const patience = window.setTimeout(() => {
      if (!disposed && revealTimer !== 'done') {
        console.warn('[AvatarMMD] assets are taking too long; showing what loaded.');
        reveal();
      }
    }, 20000);

    new MMDLoader(manager).load(
      chosen.file,
      (mesh) => {
        if (disposed) return;
        mesh.frustumCulled = false;
        handles.scene.add(mesh);
        handles.mesh = mesh;

        // Resolve the morph names this particular model actually ships with.
        const dictionary = mesh.morphTargetDictionary || {};
        handles.morphs = {};
        Object.entries(MORPH_CANDIDATES).forEach(([slot, names]) => {
          const present = names.filter((name) => name in dictionary).map((name) => dictionary[name]);
          if (present.length) handles.morphs[slot] = PAIRED.has(slot) ? present : [present[0]];
        });

        handles.bones = {};
        const pick = (key, pattern) => (bone) => {
          if (handles.bones[key] === undefined && pattern.test(bone.name)) handles.bones[key] = bone;
        };
        const matchers = [
          pick('head', /^頭$|head/i),
          pick('chest', /^上半身$|upper ?body/i),
          pick('armL', /^左腕$|left ?arm/i),
          pick('armR', /^右腕$|right ?arm/i),
          pick('elbowL', /^左ひじ$|left ?elbow/i),
          pick('elbowR', /^右ひじ$|right ?elbow/i),
          // Needed for breathing and weight shifts: without a neck, hips and
          // shoulders the whole body can only rotate as one rigid piece.
          pick('neck', /^首$|^neck$/i),
          pick('upperChest', /^上半身2$|upper ?body ?2/i),
          pick('hips', /^下半身$|lower ?body/i),
          pick('shoulderL', /^左肩$|left ?shoulder/i),
          pick('shoulderR', /^右肩$|right ?shoulder/i),
        ];
        mesh.skeleton?.bones?.forEach((bone) => matchers.forEach((m) => m(bone)));

        // MMD models are authored in a T/A pose. Bring the arms down so she is
        // standing naturally before any animation is applied.
        if (handles.bones.armL) handles.bones.armL.rotation.z = -0.62;
        if (handles.bones.armR) handles.bones.armR.rotation.z = 0.62;
        if (handles.bones.elbowL) handles.bones.elbowL.rotation.z = -0.20;
        if (handles.bones.elbowR) handles.bones.elbowR.rotation.z = 0.20;
        mesh.skeleton?.update?.();

        // Frame the upper body from the model's own size, then centre it.
        const bounds = new THREE.Box3().setFromObject(mesh);
        const size = new THREE.Vector3();
        const centre = new THREE.Vector3();
        bounds.getSize(size);
        bounds.getCenter(centre);
        // Centre on the spine, not on the bounding box. Three.js measures a
        // skinned mesh from its rest pose, so the box takes in the cape, which
        // hangs to one side and dragged the "centre" with it — she rendered
        // about 12% right of the panel centre while every DOM element around
        // her was centred correctly. A bone sits on the body's own axis and
        // no accessory can move it.
        const spine = handles.bones.upperChest || handles.bones.chest || handles.bones.hips;
        let spineY = null;
        if (spine) {
          spine.updateWorldMatrix(true, false);
          const axis = new THREE.Vector3().setFromMatrixPosition(spine.matrixWorld);
          mesh.position.x -= axis.x;
          mesh.position.z -= axis.z;
          spineY = axis.y;
        } else {
          mesh.position.x -= centre.x;
          mesh.position.z -= centre.z;
        }

        bounds.copy(new THREE.Box3().setFromObject(mesh));
        bounds.getSize(size);

        // Framing read out of MYRAA's own bundle rather than chosen by eye:
        //   { targetBone: 上半身2, targetOffset: 1.2, distance: 22, fov: 30 }
        // and it drives this same evelyn model, so the numbers transfer
        // literally. At fov 30 a distance of 22 shows 2 * 22 * tan(15°) =
        // 11.79 units; expressed against the measured 21.62-unit height that
        // is 0.545, kept as a fraction so a model built at another scale
        // still frames correctly.
        //
        // The old 0.88 framed head-to-knees and stood the camera 24 units
        // back — a third further than MYRAA — which is why the face read as
        // small and distant.
        handles.framedHeight = size.y * 0.545;
        // Aim at the bone, not at the top of the bounding box. The box takes
        // in hair and accessories that sit above the visible crown, so
        // measuring down from it left more headroom than intended.
        handles.aimHeight = spineY !== null
          ? spineY + 1.2
          : bounds.max.y - handles.framedHeight * 0.403;
        handles.refit?.();

        // Reveal is driven by the manager above, not from here: the mesh
        // being built is not the same as the model being finished.
        //
        // This used to compare itemsTotal to itemsLoaded on this line, which
        // is why she still assembled in pieces. At this instant the .pmx
        // itself has loaded and nothing else has been queued - one of one -
        // so the two were equal and the reveal fired straight away, before a
        // single texture had been asked for. She appeared bald and the hair,
        // skin and clothes landed on her afterwards.
        //
        // MMDLoader queues its textures during this callback, so the check
        // has to happen after it returns. A model that genuinely carries no
        // external textures still reveals; one that does now waits for
        // manager.onLoad.
        setTimeout(() => {
          if (!disposed && manager.itemsTotal === manager.itemsLoaded) reveal();
        }, 0);
      },
      undefined,
      (loadError) => {
        if (disposed) return;
        setError(`Character could not be loaded: ${loadError?.message || 'unknown error'}`);
        setStatus('error');
      },
    );

    // The patience timer must not outlive this effect, or it would reveal
    // a model that has already been torn down.
    return () => { disposed = true; window.clearTimeout(patience); };
  }, [characterId]);

  // ── View controls ──────────────────────────────────────────────────────
  const VIEWS = { 1: 0, 2: Math.PI / 4, 3: Math.PI / 2, 4: Math.PI };

  /* Both of these move the camera through place(), which cannot decline.
     They used to call refit(), which could - and did, whenever the panel had
     no size or the model had not been measured yet. */
  const resetView = () => {
    orbitRef.current = { yaw: 0, pitch: 0, distanceScale: 1 };
    (sceneRef.current.place || sceneRef.current.refit)?.();
  };

  const setView = (index) => {
    orbitRef.current.yaw = VIEWS[index] ?? 0;
    orbitRef.current.pitch = 0;
    (sceneRef.current.place || sceneRef.current.refit)?.();
  };

  useEffect(() => {
    const onKey = (event) => {
      /* Never hijack keys while the user is typing a message.
       *
       * Worth knowing when these keys look broken: the voice screen has a
       * message box, and if it holds focus - which it does as soon as it is
       * clicked, and often from the moment the screen opens - then A, D and
       * every other shortcut here is ignored on purpose. The buttons below
       * the character do the same things and are not affected. */
      const tag = document.activeElement?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;

      const orbit = orbitRef.current;
      const step = 0.12;
      let handled = true;
      /* VIEW LOCKED has to mean the same thing for the keyboard as it does
       * for the mouse.
       *
       * Dragging already checked it; these keys did not, so with the view
       * locked and the character deliberately held front-facing, a stray A or
       * D still swung the camera round her - and the report reads as "she
       * turned again" whichever of the two moved. Nudging is what the lock is
       * for, so nudging is what it now stops.
       *
       * The deliberate commands are left alone: L unlocks, R returns to the
       * front, 1-4 pick a named view, F toggles eye tracking. Those are asked
       * for; a repeated A is usually not. */
      const nudges = 'adwsqe';
      if (viewLockedRef.current && nudges.includes(event.key.toLowerCase())) return;
      switch (event.key.toLowerCase()) {
        case 'a': orbit.yaw -= step; break;
        case 'd': orbit.yaw += step; break;
        case 'w': orbit.pitch = Math.min(0.6, orbit.pitch + step * 0.6); break;
        case 's': orbit.pitch = Math.max(-0.4, orbit.pitch - step * 0.6); break;
        case 'q': orbit.distanceScale = Math.max(0.45, orbit.distanceScale - 0.08); break;
        case 'e': orbit.distanceScale = Math.min(2.2, orbit.distanceScale + 0.08); break;
        case 'l': setViewLocked((value) => !value); break;
        case 'f': setEyesTracking((value) => !value); break;
        case 'r': resetView(); break;
        case '1': case '2': case '3': case '4': setView(Number(event.key)); break;
        default: handled = false;
      }
      if (handled) {
        event.preventDefault();
        (sceneRef.current.place || sceneRef.current.refit)?.();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Drag to orbit, wheel to zoom — only when the view is unlocked.
  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return undefined;
    let dragging = false;
    let lastX = 0;
    let lastY = 0;

    const onDown = (e) => { if (!viewLocked) { dragging = true; lastX = e.clientX; lastY = e.clientY; } };
    const onUp = () => { dragging = false; };
    const onMove = (e) => {
      const rect = mount.getBoundingClientRect();
      pointerRef.current = {
        x: ((e.clientX - rect.left) / rect.width) * 2 - 1,
        y: ((e.clientY - rect.top) / rect.height) * 2 - 1,
      };
      if (!dragging) return;
      const orbit = orbitRef.current;
      orbit.yaw += (e.clientX - lastX) * 0.006;
      orbit.pitch = Math.max(-0.4, Math.min(0.6, orbit.pitch - (e.clientY - lastY) * 0.004));
      lastX = e.clientX;
      lastY = e.clientY;
      sceneRef.current.refit?.();
    };
    const onWheel = (e) => {
      if (viewLocked) return;
      e.preventDefault();
      const orbit = orbitRef.current;
      orbit.distanceScale = Math.max(0.45, Math.min(2.2, orbit.distanceScale + Math.sign(e.deltaY) * 0.08));
      sceneRef.current.refit?.();
    };

    mount.addEventListener('pointerdown', onDown);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointermove', onMove);
    mount.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      mount.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointermove', onMove);
      mount.removeEventListener('wheel', onWheel);
    };
  }, [viewLocked]);

  // ── Listen to the assistant's voice ────────────────────────────────────
  useEffect(() => {
    if (!speechSource || !speechContext) return undefined;
    const analyser = speechContext.createAnalyser();
    analyser.fftSize = 256;
    analyser.smoothingTimeConstant = 0.6;
    speechSource.connect(analyser);
    analyserRef.current = analyser;
    return () => {
      try { speechSource.disconnect(analyser); } catch { /* already gone */ }
      analyserRef.current = null;
    };
  }, [speechSource, speechContext]);

  // ── Animation ──────────────────────────────────────────────────────────
  useEffect(() => {
    const handles = sceneRef.current;
    if (!handles.renderer) return undefined;

    const levels = new Uint8Array(128);
    let blinkIn = 2 + Math.random() * 3;
    let vowel = 0;
    let vowelTimer = 0;

    // Persistent idle-motion state: breath phase, current energy, and the
    // weight shift currently in progress.
    // Current blended expression, and the gesture currently playing.
    const expression = Object.fromEntries(EXPRESSION_KEYS.map((key) => [key, 0]));
    const flicker = { face: null, until: 0, next: 4 + Math.random() * 4 };
    let winkIn = 0;
    let winkedFor = 0;
    // The lift/open values are held here, not recomputed as targets each
    // frame, because a gesture change used to move the arms to their new pose
    // in a single frame. Eased toward the target instead, so a shape change
    // is a movement rather than a cut.
    const gesture = {
      weight: 0, timer: 0, next: 1.5, shape: 0, side: 1,
      liftL: 0, liftR: 0, openL: 0, openR: 0,
      // The elbows follow these, which trail the shoulders slightly.
      elbowL: 0, elbowR: 0,
    };

    const idle = {
      energy: 0.34,
      breathPhase: Math.random(),
      postureTimer: 0,
      postureNext: 4 + Math.random() * 5,
      posture: { active: false, weight: 0, roll: 0, yaw: 0, elapsed: 0, duration: 0 },
    };

    const setMorph = (slot, value) => {
      const indices = handles.morphs[slot];
      if (!indices || !handles.mesh?.morphTargetInfluences) return;
      indices.forEach((index) => { handles.mesh.morphTargetInfluences[index] = value; });
    };

    const animate = () => {
      handles.frameId = requestAnimationFrame(animate);
      const delta = handles.clock.getDelta();
      const time = handles.clock.getElapsedTime();
      const { isSpeaking: speaking, isListening: listening, isThinking: thinking } = stateRef.current;

      if (handles.mesh) {
        // How loud the reply is right now decides how far the mouth opens.
        if (analyserRef.current) {
          analyserRef.current.getByteFrequencyData(levels);
          let sum = 0;
          for (let i = 0; i < levels.length; i += 1) sum += levels[i];
          const target = speaking ? Math.min(1, (sum / levels.length) / 68) : 0;
          loudnessRef.current += (target - loudnessRef.current) * Math.min(1, delta * 14);
        } else {
          const target = speaking ? 0.5 + Math.sin(time * 10) * 0.25 : 0;
          loudnessRef.current += (target - loudnessRef.current) * Math.min(1, delta * 12);
        }

        // Cycle vowels so speech does not hold a single shape.
        vowelTimer += delta;
        if (vowelTimer > 0.12) {
          vowelTimer = 0;
          vowel = (vowel + 1 + Math.floor(Math.random() * 2)) % VOWELS.length;
        }
        VOWELS.forEach((slot, index) => {
          setMorph(slot, index === vowel ? loudnessRef.current : 0);
        });

        // ── Expression ──
        // The base face follows what she is doing; the mood of what she is
        // saying is laid over it while she says it and for four seconds
        // after; and when nothing is going on, a small change now and then.
        const loud = loudnessRef.current;
        let base = EXPRESSIONS.idle;
        if (speaking) base = EXPRESSIONS.speaking;
        else if (thinking) base = EXPRESSIONS.thinking;
        else if (listening) base = EXPRESSIONS.listening;

        const { mood: said, at } = moodRef.current;
        const moodLive = said !== 'neutral' && (speaking || performance.now() - at < 4000);
        const moodFace = moodLive ? (EXPRESSIONS[said] || {}) : null;

        if (!speaking && !thinking && !moodLive) {
          flicker.next -= delta;
          if (flicker.next <= 0) {
            flicker.face = IDLE_FLICKERS[Math.floor(Math.random() * IDLE_FLICKERS.length)];
            flicker.until = time + 1.6 + Math.random() * 1.6;
            flicker.next = 5 + Math.random() * 5;
          }
        }
        const flickerFace = flicker.face && time < flicker.until ? flicker.face : null;

        EXPRESSION_KEYS.forEach((slot) => {
          let target = base[slot] || 0;
          if (moodFace) target = Math.max(target * 0.4, moodFace[slot] || 0);
          if (flickerFace) target = Math.max(target, flickerFace[slot] || 0);
          // Emphasis: the loud parts of a happy line brighten the face.
          if (speaking && (slot === 'smile' || slot === 'mouthUp') && (said === 'joyful' || said === 'warm')) {
            target = Math.min(1, target + loud * 0.2);
          }
          const current = expression[slot] || 0;
          // Eased, never snapped; a little quicker toward a new feeling.
          expression[slot] = current + (target - current) * Math.min(1, delta * (moodFace ? 6 : 4));
          setMorph(slot, expression[slot]);
        });

        // One quick wink on a playful line - once per line, not a tic.
        if (moodLive && said === 'playful' && winkedFor !== at && performance.now() - at > 500) {
          winkedFor = at;
          winkIn = 0.32;
        }
        if (winkIn > 0) {
          winkIn -= delta;
          setMorph('wink', Math.sin((Math.max(0, winkIn) / 0.32) * Math.PI));
        } else {
          setMorph('wink', 0);
        }

        blinkIn -= delta;
        if (blinkIn <= 0) {
          setMorph('blink', Math.max(0, Math.sin((0.18 + blinkIn) * Math.PI * 5.5)));
          if (blinkIn < -0.18) blinkIn = 2.5 + Math.random() * 3.5;
        } else {
          setMorph('blink', 0);
        }

        // ── Idle life ────────────────────────────────────────────────────
        // Energy ramps rather than jumping, so she settles after speaking
        // instead of snapping back to a resting pose.
        const energyTarget = speaking ? 1 : thinking ? 0.62 : 0.34;
        idle.energy += (energyTarget - idle.energy) * Math.min(1, delta * 2.2);
        const energy = idle.energy;

        // Breathing speeds up a little while she is talking.
        idle.breathPhase += delta * (speaking ? 0.30 : 0.22);
        const breath = breathCurve(idle.breathPhase);
        // Centred on zero so the chest rises and falls around its rest pose.
        const breathSigned = breath - 0.5;

        // Weight shifts: stand on one leg for a while, then change over.
        idle.postureTimer += delta;
        if (!idle.posture.active && idle.postureTimer >= idle.postureNext) {
          idle.posture = {
            active: true,
            elapsed: 0,
            duration: 3.2 + Math.random() * 2.6,
            roll: (Math.random() * 2 - 1),
            yaw: (Math.random() * 2 - 1) * 0.6,
          };
        }
        if (idle.posture.active) {
          idle.posture.elapsed += delta;
          const t = idle.posture.elapsed / idle.posture.duration;
          // Ease in, hold, ease out — a shift, not a wobble.
          idle.posture.weight = t < 0.5 ? smoothstep01(t * 2) : smoothstep01((1 - t) * 2);
          if (t >= 1) {
            idle.posture = { active: false, weight: 0, roll: 0, yaw: 0, elapsed: 0, duration: 0 };
            idle.postureTimer = 0;
            idle.postureNext = 5 + Math.random() * 7;
          }
        }
        const postureWeight = (idle.posture.weight || 0) * energy;
        const postureRoll = (idle.posture.roll || 0) * postureWeight;
        const postureYaw = (idle.posture.yaw || 0) * postureWeight;

        // Slow lateral sway, independent of breath so the two never lock up.
        const swayPhase = Math.sin(time * 0.27);

        const bones = handles.bones;

        if (bones.hips) {
          bones.hips.rotation.z = swayPhase * MOTION.swayHipRoll * energy
            + postureRoll * MOTION.postureHipRoll;
          // Held: the weight still shifts and the chest still counters it,
          // but she does not turn away from whoever is watching.
          bones.hips.rotation.y = holdFacingRef.current ? 0
            : fractalNoise(time * 0.11) * MOTION.swayHipYaw * energy
              + postureYaw * MOTION.postureHipRoll;
        }

        if (bones.chest) {
          bones.chest.rotation.x = breathSigned * MOTION.breathChest;
          // Recompute from the rest pose each frame. Adding this gesture to
          // last frame's yaw accumulated a full turn during long replies.
          bones.chest.rotation.y = 0;
          // Counter-rotate against the hips: the torso stays upright while the
          // weight moves, which is what reads as balance.
          bones.chest.rotation.z = -swayPhase * MOTION.swayChestCounter * energy
            - postureRoll * MOTION.postureChestRoll;
        }
        if (bones.upperChest) {
          bones.upperChest.rotation.x = breathSigned * MOTION.breathUpperChest;
        }
        if (bones.neck) {
          // The neck absorbs part of the chest's rise so the head stays level.
          bones.neck.rotation.x = -breathSigned * MOTION.breathNeckCounter;
        }

        const shoulderLift = breathSigned * MOTION.breathShoulder;
        const shoulderNoise = fractalNoise(time * 0.23 + 11) * MOTION.microShoulder * energy;
        if (bones.shoulderL) bones.shoulderL.rotation.z = -shoulderLift + shoulderNoise;
        if (bones.shoulderR) bones.shoulderR.rotation.z = shoulderLift - shoulderNoise;

        if (bones.head) {
          // Micro-motion on noise rather than a sine: a real head never traces
          // the same arc twice.
          const microYaw = fractalNoise(time * 0.19) * MOTION.microHead * 6 * energy;
          const microPitch = fractalNoise(time * 0.16 + 31) * MOTION.microHead * 3.4 * energy;
          const headRoll = -postureRoll * MOTION.postureHeadRoll
            + fractalNoise(time * 0.13 + 57) * MOTION.microHead * 1.6 * energy;

          if (eyesTrackingRef.current && !holdFacingRef.current) {
            // Turn toward the pointer, so she appears to look at you.
            const { x, y } = pointerRef.current;
            bones.head.rotation.y = microYaw * 0.4 + x * 0.35;
            bones.head.rotation.x = microPitch * 0.4 + y * 0.20 - breathSigned * 0.004;
          } else {
            // The nod stays; the turn goes. Pitch is what reads as
            // listening and emphasis, and it never takes her face away.
            bones.head.rotation.y = holdFacingRef.current ? 0 : microYaw;
            bones.head.rotation.x = microPitch - breathSigned * 0.004;
          }
          bones.head.rotation.z = headRoll;
        }

        // Arms hang and drift; they gesture more while she is talking.
        // ── Gesture ──
        // Arms hung still while she talked, which is the main reason she
        // looked inert. While speaking they lift and move on the rhythm of
        // her own voice, and a new gesture shape is picked every few
        // seconds so the motion does not cycle visibly.
        gesture.timer += delta;
        if (speaking && gesture.timer > gesture.next) {
          gesture.timer = 0;
          gesture.next = 2.2 + Math.random() * 3.4;
          gesture.shape = Math.floor(Math.random() * 3);
          gesture.side = Math.random() < 0.5 ? -1 : 1;
        }
        // Ease the whole gesture layer in and out with speech.
        gesture.weight += ((speaking ? 1 : 0) - gesture.weight) * Math.min(1, delta * 2.6);
        const gw = gesture.weight;
        const beat = loud * gw;

        const armDrift = 0.05 + energy * 0.11;
        const armPhase = fractalNoise(time * 0.21 + 3);
        const armPhaseB = fractalNoise(time * 0.21 + 71);
        let wantLiftL = 0;
        let wantLiftR = 0;
        let wantOpenL = 0;
        let wantOpenR = 0;
        if (gesture.shape === 0) {          // both hands open outward
          wantLiftL = 0.52; wantLiftR = 0.52; wantOpenL = 0.30; wantOpenR = 0.30;
        } else if (gesture.shape === 1) {   // one hand leads
          if (gesture.side < 0) { wantLiftL = 0.78; wantOpenL = 0.38; wantLiftR = 0.14; }
          else { wantLiftR = 0.78; wantOpenR = 0.38; wantLiftL = 0.14; }
        } else {                            // small contained beats
          wantLiftL = 0.28; wantLiftR = 0.28; wantOpenL = 0.12; wantOpenR = 0.12;
        }

        // Reach the new pose over about a third of a second instead of in one
        // frame. Written as an exponential rather than `delta * rate` so the
        // speed does not change with the frame rate - on a fast phone the
        // linear form eased faster, which is part of why this read as snapping.
        // The two arms are given slightly different rates: limbs that start
        // and stop together look mechanical.
        const easeL = 1 - Math.exp(-delta * 3.4);
        const easeR = 1 - Math.exp(-delta * 3.0);
        gesture.liftL += (wantLiftL - gesture.liftL) * easeL;
        gesture.liftR += (wantLiftR - gesture.liftR) * easeR;
        gesture.openL += (wantOpenL - gesture.openL) * easeL;
        gesture.openR += (wantOpenR - gesture.openR) * easeR;

        // The beat rides on top, so the arms punctuate loud syllables. One
        // shared sine drove both arms in exact mirror image, at a fixed rate,
        // which is the marionette look: two hands on one string. Each arm now
        // has its own rate and offset, so they agree without matching.
        const pulseL = Math.sin(time * 5.2) * 0.105 * beat;
        const pulseR = Math.sin(time * 4.3 + 1.9) * 0.095 * beat;

        if (bones.armL) {
          bones.armL.rotation.z = -0.62 - (armPhase * 0.5 + 0.5) * armDrift
            + (gesture.liftL + pulseL) * gw;
          bones.armL.rotation.x = -gesture.openL * gw;
        }
        if (bones.armR) {
          bones.armR.rotation.z = 0.62 + (armPhaseB * 0.5 + 0.5) * armDrift
            - (gesture.liftR + pulseR) * gw;
          bones.armR.rotation.x = -gesture.openR * gw;
        }

        // The forearm trails the upper arm. Elbows that bent in perfect step
        // with the shoulder made each arm one rigid piece hinged in the
        // middle; a real forearm arrives a moment late and settles after the
        // shoulder has stopped. This is that lag, and nothing more.
        const elbowLag = 1 - Math.exp(-delta * 1.9);
        gesture.elbowL += (gesture.liftL - gesture.elbowL) * elbowLag;
        gesture.elbowR += (gesture.liftR - gesture.elbowR) * elbowLag;

        if (bones.elbowL) {
          bones.elbowL.rotation.z = -0.20 - Math.abs(armPhase) * armDrift * 0.8
            - gesture.elbowL * gw * 0.8;
        }
        if (bones.elbowR) {
          bones.elbowR.rotation.z = 0.20 + Math.abs(armPhaseB) * armDrift * 0.8
            + gesture.elbowR * gw * 0.8;
        }

        // Arms alone are not what makes someone look like they are talking.
        // People nod into their own sentences, turn slightly on a phrase and
        // lean a little with emphasis, and with the head and torso perfectly
        // still the whole thing read as a puppet with moving arms. These are
        // added on top of the idle motion already there, so she keeps
        // breathing and drifting underneath.
        if (bones.head && gw > 0.001) {
          const nod = Math.sin(time * 4.3) * 0.055 * beat
            + fractalNoise(time * 0.7 + 11) * 0.045 * gw;
          const turn = fractalNoise(time * 0.45 + 23) * 0.075 * gw;
          bones.head.rotation.x += nod;
          if (!holdFacingRef.current) bones.head.rotation.y += turn;
          bones.head.rotation.z += fractalNoise(time * 0.38 + 91) * 0.035 * gw;
        }
        if (bones.chest && gw > 0.001) {
          bones.chest.rotation.x += Math.sin(time * 3.1) * 0.022 * beat;
          bones.chest.rotation.y = holdFacingRef.current ? 0
            : fractalNoise(time * 0.33 + 47) * 0.05 * gw;
        }
      }

      handles.renderer.render(handles.scene, handles.camera);
    };

    animate();
    return () => {
      if (handles.frameId) cancelAnimationFrame(handles.frameId);
    };
  }, []);

  return (
    <div className={`absolute inset-0 w-full h-full overflow-hidden select-none ${className}`} style={{ minHeight: '260px' }}>
      {/* No backdrop of her own: she stands in her world (CharacterScene),
          with a soft rim of light behind her so she lifts off it. */}
      <div
        className="pointer-events-none absolute inset-0"
        style={{ background: 'radial-gradient(30% 42% at 50% 42%, rgba(255,190,215,.16), transparent 72%)' }}
        aria-hidden="true"
      />
      {/* Textures stream in after the mesh, so an unhidden canvas showed an
          untextured figure first. It fades in once she is actually dressed. */}
      <div
        ref={mountRef}
        className="relative w-full h-full transition-opacity duration-700"
        /* The view ends wherever the stage ends, often mid-figure - a hard
           straight line across her (reported as a gap below her). Faded out
           instead, she stands into the light at her feet. */
        style={{
          opacity: status === 'ready' ? 1 : 0,
          maskImage: 'linear-gradient(to bottom, #000 68%, rgba(0,0,0,0.6) 84%, transparent 100%)',
          WebkitMaskImage: 'linear-gradient(to bottom, #000 68%, rgba(0,0,0,0.6) 84%, transparent 100%)',
        }}
      />
      {/* View controls */}
      {status === 'ready' && (
        <div className="mmd-hud voice-glass absolute z-10 bottom-2 right-2 flex flex-col items-end gap-1 rounded-2xl p-2 font-mono text-[11px] select-none">
          <div className="flex gap-1">
            <button
              type="button"
              onClick={() => setViewLocked((v) => !v)}
              className={`px-2 py-1 rounded border transition-colors cursor-pointer ${
                viewLocked ? 'border-amber-400/60 text-amber-300 bg-amber-500/10' : 'border-white/15 text-white/50 hover:text-white'
              }`}
            >
              {viewLocked ? 'VIEW LOCKED' : 'VIEW FREE'}
            </button>
            <button
              type="button"
              onClick={() => setEyesTracking((v) => !v)}
              className={`px-2 py-1 rounded border transition-colors cursor-pointer ${
                eyesTracking ? 'border-cyan-400/60 text-cyan-300 bg-cyan-500/10' : 'border-white/15 text-white/50 hover:text-white'
              }`}
            >
              EYES TRACKING
            </button>
            {/* The one that answers "I want front and I want her to stay
                there". VIEW LOCKED next to it means the camera; this means
                her, and the two were being confused for each other. */}
            <button
              type="button"
              onClick={() => setHoldFacing((v) => !v)}
              className={`px-2 py-1 rounded border transition-colors cursor-pointer ${
                holdFacing ? 'border-emerald-400/60 text-emerald-300 bg-emerald-500/10' : 'border-white/15 text-white/50 hover:text-white'
              }`}
              title={holdFacing ? 'She holds the way she is facing' : 'She turns a little as she talks'}
            >
              {holdFacing ? 'FACING HELD' : 'FACING FREE'}
            </button>
          </div>
          <div className="flex gap-1">
            {[['FRONT', 1], ['¾', 2], ['SIDE', 3], ['BACK', 4]].map(([label, index]) => (
              <button
                key={label}
                type="button"
                onClick={() => setView(index)}
                className="min-h-8 px-2 py-1 rounded border border-white/30 text-white/90 hover:text-white hover:border-white/60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-300 transition-colors cursor-pointer"
              >
                {label}
              </button>
            ))}
          </div>
          {/* Keyboard shortcuts, so this is only worth showing where there is
              a keyboard. On the phone it was a line of instructions for keys
              that do not exist, taking a row from a screen that has none to
              spare and running under the message box. */}
          <span className="mmd-key-hint text-white/25 pr-1">
            WASD rotate · Q/E zoom · L lock · F eyes · R reset · 1-4 views
          </span>
        </div>
      )}

      {status === 'loading' && (
        <div className="absolute inset-0 flex items-center justify-center">
          <span className="font-mono text-[10px] uppercase tracking-widest text-emerald-400/70 animate-pulse">
            Loading character…
          </span>
        </div>
      )}
      {status === 'error' && (
        <div className="absolute inset-0 flex items-center justify-center px-4 text-center">
          <span className="font-mono text-[10px] text-rose-400/90">{error}</span>
        </div>
      )}
    </div>
  );
};

export default AvatarMMD;
