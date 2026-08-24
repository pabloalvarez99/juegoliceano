import * as THREE from 'three';
import {
  BALL_RADIUS,
  CENTRE_CIRCLE_RADIUS,
  CORNER_ARC_RADIUS,
  GOAL_DEPTH,
  GOAL_HEIGHT,
  GOAL_WIDTH,
  HALF_LENGTH,
  HALF_WIDTH,
  PENALTY_AREA_DEPTH,
  PENALTY_AREA_WIDTH,
  PENALTY_SPOT_DISTANCE,
  PITCH_LENGTH,
  PITCH_WIDTH,
  SIX_YARD_DEPTH,
  SIX_YARD_WIDTH,
} from '@futbol/core';

const WHITE = new THREE.MeshStandardMaterial({ color: 0xf5f7e9, roughness: 0.72 });
const METAL = new THREE.MeshStandardMaterial({ color: 0xdde4e7, roughness: 0.36, metalness: 0.5 });
const LINE_Y = 0.026;
const LINE_WIDTH = 0.11;

function boxLine(scene: THREE.Group, x: number, z: number, length: number, width: number): void {
  const geometry = new THREE.BoxGeometry(length, 0.035, width);
  const line = new THREE.Mesh(geometry, WHITE);
  line.position.set(x, LINE_Y, z);
  line.receiveShadow = true;
  scene.add(line);
}

function circlePoints(radius: number, start = 0, end = Math.PI * 2, segments = 72): THREE.Vector3[] {
  return Array.from({ length: segments + (end - start >= Math.PI * 2 ? 0 : 1) }, (_, i) => {
    const denominator = end - start >= Math.PI * 2 ? segments : Math.max(1, segments - 1);
    const a = start + (end - start) * (i / denominator);
    return new THREE.Vector3(Math.cos(a) * radius, LINE_Y + 0.012, Math.sin(a) * radius);
  });
}

function createPitchMarkings(): THREE.Group {
  const lines = new THREE.Group();
  lines.name = 'Regulation pitch markings';
  boxLine(lines, 0, -HALF_WIDTH, PITCH_LENGTH + LINE_WIDTH, LINE_WIDTH);
  boxLine(lines, 0, HALF_WIDTH, PITCH_LENGTH + LINE_WIDTH, LINE_WIDTH);
  boxLine(lines, -HALF_LENGTH, 0, LINE_WIDTH, PITCH_WIDTH + LINE_WIDTH);
  boxLine(lines, HALF_LENGTH, 0, LINE_WIDTH, PITCH_WIDTH + LINE_WIDTH);
  boxLine(lines, 0, 0, LINE_WIDTH, PITCH_WIDTH);

  for (const side of [-1, 1] as const) {
    const goalX = side * HALF_LENGTH;
    const penaltyInner = goalX - side * PENALTY_AREA_DEPTH;
    const sixInner = goalX - side * SIX_YARD_DEPTH;
    boxLine(lines, penaltyInner, 0, LINE_WIDTH, PENALTY_AREA_WIDTH);
    boxLine(lines, goalX - side * PENALTY_AREA_DEPTH / 2, -PENALTY_AREA_WIDTH / 2, PENALTY_AREA_DEPTH, LINE_WIDTH);
    boxLine(lines, goalX - side * PENALTY_AREA_DEPTH / 2, PENALTY_AREA_WIDTH / 2, PENALTY_AREA_DEPTH, LINE_WIDTH);
    boxLine(lines, sixInner, 0, LINE_WIDTH, SIX_YARD_WIDTH);
    boxLine(lines, goalX - side * SIX_YARD_DEPTH / 2, -SIX_YARD_WIDTH / 2, SIX_YARD_DEPTH, LINE_WIDTH);
    boxLine(lines, goalX - side * SIX_YARD_DEPTH / 2, SIX_YARD_WIDTH / 2, SIX_YARD_DEPTH, LINE_WIDTH);

    const spot = new THREE.Mesh(new THREE.CircleGeometry(0.12, 16), WHITE);
    spot.rotation.x = -Math.PI / 2;
    spot.position.set(goalX - side * PENALTY_SPOT_DISTANCE, LINE_Y + 0.014, 0);
    lines.add(spot);

    const penaltyArcCentre = goalX - side * PENALTY_SPOT_DISTANCE;
    const intersectionX = goalX - side * PENALTY_AREA_DEPTH;
    const offset = Math.abs(intersectionX - penaltyArcCentre);
    const arcHalf = Math.acos(offset / CENTRE_CIRCLE_RADIUS);
    const base = side === 1 ? Math.PI : 0;
    const arc = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints(circlePoints(CENTRE_CIRCLE_RADIUS, base - arcHalf, base + arcHalf, 28)),
      new THREE.LineBasicMaterial({ color: 0xf5f7e9 }),
    );
    arc.position.x = penaltyArcCentre;
    lines.add(arc);
  }

  const centre = new THREE.LineLoop(
    new THREE.BufferGeometry().setFromPoints(circlePoints(CENTRE_CIRCLE_RADIUS)),
    new THREE.LineBasicMaterial({ color: 0xf5f7e9 }),
  );
  lines.add(centre);
  const centreSpot = new THREE.Mesh(new THREE.CircleGeometry(0.12, 16), WHITE);
  centreSpot.rotation.x = -Math.PI / 2;
  centreSpot.position.y = LINE_Y + 0.014;
  lines.add(centreSpot);

  for (const x of [-HALF_LENGTH, HALF_LENGTH]) {
    for (const z of [-HALF_WIDTH, HALF_WIDTH]) {
      const quadrant = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(circlePoints(CORNER_ARC_RADIUS, 0, Math.PI / 2, 18)),
        new THREE.LineBasicMaterial({ color: 0xf5f7e9 }),
      );
      quadrant.scale.set(Math.sign(-x), 1, Math.sign(-z));
      quadrant.position.set(x, 0, z);
      lines.add(quadrant);
    }
  }
  return lines;
}

function createGoal(side: -1 | 1): THREE.Group {
  const goal = new THREE.Group();
  goal.name = `${side < 0 ? 'Home' : 'Away'} goal`;
  const postRadius = 0.065;
  const postGeometry = new THREE.CylinderGeometry(postRadius, postRadius, GOAL_HEIGHT, 10);
  const crossGeometry = new THREE.CylinderGeometry(postRadius, postRadius, GOAL_WIDTH, 10);
  for (const z of [-GOAL_WIDTH / 2, GOAL_WIDTH / 2]) {
    const post = new THREE.Mesh(postGeometry, WHITE);
    post.position.set(side * HALF_LENGTH, GOAL_HEIGHT / 2, z);
    post.castShadow = true;
    goal.add(post);
  }
  const cross = new THREE.Mesh(crossGeometry, WHITE);
  cross.rotation.x = Math.PI / 2;
  cross.position.set(side * HALF_LENGTH, GOAL_HEIGHT, 0);
  cross.castShadow = true;
  goal.add(cross);

  const backX = side * (HALF_LENGTH + GOAL_DEPTH);
  const netPoints: THREE.Vector3[] = [];
  const netStep = GOAL_WIDTH / 12;
  for (let z = -GOAL_WIDTH / 2; z <= GOAL_WIDTH / 2 + 0.001; z += netStep) {
    netPoints.push(
      new THREE.Vector3(side * HALF_LENGTH, 0, z), new THREE.Vector3(backX, 0, z),
      new THREE.Vector3(side * HALF_LENGTH, GOAL_HEIGHT, z), new THREE.Vector3(backX, GOAL_HEIGHT * 0.78, z),
    );
  }
  const verticalStep = GOAL_HEIGHT / 5;
  for (let y = 0; y <= GOAL_HEIGHT + 0.001; y += verticalStep) {
    netPoints.push(
      new THREE.Vector3(backX, y * 0.78, -GOAL_WIDTH / 2), new THREE.Vector3(backX, y * 0.78, GOAL_WIDTH / 2),
      new THREE.Vector3(side * HALF_LENGTH, y, -GOAL_WIDTH / 2), new THREE.Vector3(side * HALF_LENGTH, y, GOAL_WIDTH / 2),
    );
  }
  const net = new THREE.LineSegments(
    new THREE.BufferGeometry().setFromPoints(netPoints),
    new THREE.LineBasicMaterial({ color: 0xe8eef0, transparent: true, opacity: 0.46 }),
  );
  goal.add(net);
  return goal;
}

function createCornerFlags(): THREE.Group {
  const flags = new THREE.Group();
  const poleGeometry = new THREE.CylinderGeometry(0.025, 0.025, 1.6, 7);
  const flagGeometry = new THREE.BufferGeometry();
  flagGeometry.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 0, -0.48, 0, 0.68, -0.18, 0], 3));
  flagGeometry.setIndex([0, 1, 2]);
  const flagMaterial = new THREE.MeshStandardMaterial({ color: 0xffd638, side: THREE.DoubleSide });
  for (const x of [-HALF_LENGTH, HALF_LENGTH]) {
    for (const z of [-HALF_WIDTH, HALF_WIDTH]) {
      const pole = new THREE.Mesh(poleGeometry, METAL);
      pole.position.set(x, 0.8, z);
      pole.castShadow = true;
      flags.add(pole);
      const flag = new THREE.Mesh(flagGeometry, flagMaterial);
      flag.position.set(x, 1.58, z);
      flag.rotation.y = Math.atan2(-z, -x);
      flags.add(flag);
    }
  }
  return flags;
}

function createStands(): THREE.Group {
  const stadium = new THREE.Group();
  stadium.name = 'Four-sided stadium';
  const concrete = new THREE.MeshStandardMaterial({ color: 0x27333b, roughness: 0.9 });
  const fascia = new THREE.MeshStandardMaterial({ color: 0x10191f, roughness: 0.65 });
  const standSpecs = [
    { x: 0, z: -(HALF_WIDTH + 15), w: PITCH_LENGTH + 26, d: 18, rot: 0 },
    { x: 0, z: HALF_WIDTH + 15, w: PITCH_LENGTH + 26, d: 18, rot: 0 },
    { x: -(HALF_LENGTH + 13), z: 0, w: PITCH_WIDTH + 18, d: 14, rot: Math.PI / 2 },
    { x: HALF_LENGTH + 13, z: 0, w: PITCH_WIDTH + 18, d: 14, rot: Math.PI / 2 },
  ];
  for (const spec of standSpecs) {
    const stand = new THREE.Group();
    stand.position.set(spec.x, 0, spec.z);
    stand.rotation.y = spec.rot;
    for (let tier = 0; tier < 7; tier += 1) {
      const step = new THREE.Mesh(new THREE.BoxGeometry(spec.w, 0.85, spec.d / 7 + 0.18), concrete);
      step.position.set(0, tier * 0.72 + 0.38, (tier - 3) * (spec.d / 7));
      stand.add(step);
    }
    const rail = new THREE.Mesh(new THREE.BoxGeometry(spec.w, 0.8, 0.32), fascia);
    rail.position.set(0, 1.05, -spec.d / 2 - 0.15);
    stand.add(rail);
    stadium.add(stand);
  }
  return stadium;
}

function createCrowd(): THREE.InstancedMesh {
  const colors = [0xe85244, 0x2388d9, 0xf0c84b, 0xe8e8e2, 0x22313a, 0x50a066];
  const geometry = new THREE.IcosahedronGeometry(0.34, 0);
  // Faces in the high stands are too small for directional shading to read;
  // unlit club colours make the crowd feel dense without extra lights.
  const material = new THREE.MeshBasicMaterial({ vertexColors: true });
  const perLongSide = 420;
  const perEnd = 210;
  const crowd = new THREE.InstancedMesh(geometry, material, perLongSide * 2 + perEnd * 2);
  crowd.name = 'Instanced crowd';
  crowd.frustumCulled = true;
  const matrix = new THREE.Matrix4();
  const color = new THREE.Color();
  let index = 0;
  const placeRow = (length: number, fixed: number, rotate: boolean, count: number, sideSeed: number): void => {
    for (let i = 0; i < count; i += 1) {
      const row = i % 7;
      const lane = Math.floor(i / 7);
      const lanes = Math.ceil(count / 7);
      const along = -length / 2 + (lane + 0.4 + ((i * 17) % 9) / 18) * (length / lanes);
      const back = row * 1.75;
      const px = rotate ? fixed + Math.sign(fixed) * back : along;
      const pz = rotate ? along : fixed + Math.sign(fixed) * back;
      const py = 1.55 + row * 0.72 + ((i * 13) % 5) * 0.04;
      matrix.makeTranslation(px, py, pz);
      crowd.setMatrixAt(index, matrix);
      crowd.setColorAt(index, color.setHex(colors[(i * 5 + sideSeed) % colors.length] ?? colors[0]!));
      index += 1;
    }
  };
  placeRow(PITCH_LENGTH + 22, -(HALF_WIDTH + 8.5), false, perLongSide, 0);
  placeRow(PITCH_LENGTH + 22, HALF_WIDTH + 8.5, false, perLongSide, 2);
  placeRow(PITCH_WIDTH + 14, -(HALF_LENGTH + 7), true, perEnd, 3);
  placeRow(PITCH_WIDTH + 14, HALF_LENGTH + 7, true, perEnd, 5);
  crowd.instanceMatrix.needsUpdate = true;
  if (crowd.instanceColor) crowd.instanceColor.needsUpdate = true;
  return crowd;
}

function createScoreboard(): THREE.Group {
  const board = new THREE.Group();
  const frame = new THREE.Mesh(new THREE.BoxGeometry(13, 5.2, 0.8), new THREE.MeshStandardMaterial({ color: 0x111820, metalness: 0.5 }));
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(11.5, 3.8), new THREE.MeshBasicMaterial({ color: 0x142f35 }));
  screen.position.z = -0.42;
  screen.rotation.y = Math.PI;
  board.add(frame, screen);
  board.position.set(HALF_LENGTH * 0.56, 12.5, HALF_WIDTH + 29);
  board.rotation.x = -0.06;
  return board;
}

function createFloodlights(): THREE.Group {
  const lights = new THREE.Group();
  const mastMaterial = new THREE.MeshStandardMaterial({ color: 0x59666d, metalness: 0.65, roughness: 0.38 });
  const bulbMaterial = new THREE.MeshBasicMaterial({ color: 0xfff5d7 });
  for (const x of [-HALF_LENGTH - 8, HALF_LENGTH + 8]) {
    for (const z of [-HALF_WIDTH - 15, HALF_WIDTH + 15]) {
      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.42, 26, 8), mastMaterial);
      mast.position.set(x, 13, z);
      lights.add(mast);
      const rack = new THREE.Mesh(new THREE.BoxGeometry(6.4, 2.8, 0.35), mastMaterial);
      rack.position.set(x, 25.5, z - Math.sign(z) * 0.4);
      lights.add(rack);
      for (let ix = -2; ix <= 2; ix += 1) {
        for (let iy = 0; iy < 2; iy += 1) {
          const bulb = new THREE.Mesh(new THREE.CircleGeometry(0.38, 10), bulbMaterial);
          bulb.position.set(x + ix * 1.05, 25 + iy * 1.05, z - Math.sign(z) * 0.61);
          bulb.rotation.y = z > 0 ? Math.PI : 0;
          lights.add(bulb);
        }
      }
    }
  }
  return lights;
}

export function createWorld(scene: THREE.Scene): void {
  scene.background = new THREE.Color(0x7898aa);
  scene.fog = new THREE.Fog(0x7898aa, 105, 205);

  const outer = new THREE.Mesh(
    new THREE.PlaneGeometry(PITCH_LENGTH + 26, PITCH_WIDTH + 22),
    new THREE.MeshStandardMaterial({ color: 0x315b35, roughness: 1 }),
  );
  outer.rotation.x = -Math.PI / 2;
  outer.position.y = -0.035;
  outer.receiveShadow = true;
  scene.add(outer);

  const stripeCount = 14;
  const stripeLength = PITCH_LENGTH / stripeCount;
  const grassMaterials = [
    new THREE.MeshStandardMaterial({ color: 0x287c3c, roughness: 0.97 }),
    new THREE.MeshStandardMaterial({ color: 0x2f8944, roughness: 0.97 }),
  ];
  for (let stripe = 0; stripe < stripeCount; stripe += 1) {
    const grass = new THREE.Mesh(new THREE.PlaneGeometry(stripeLength + 0.015, PITCH_WIDTH), grassMaterials[stripe % 2]!);
    grass.rotation.x = -Math.PI / 2;
    grass.position.set(-HALF_LENGTH + stripeLength * (stripe + 0.5), 0, 0);
    grass.receiveShadow = true;
    scene.add(grass);
  }
  scene.add(createPitchMarkings(), createGoal(-1), createGoal(1), createCornerFlags());
  scene.add(createStands(), createCrowd(), createScoreboard(), createFloodlights());

  const hemisphere = new THREE.HemisphereLight(0xcfe5ff, 0x37512d, 2.15);
  scene.add(hemisphere);
  const sun = new THREE.DirectionalLight(0xfff2d1, 2.55);
  sun.position.set(-34, 62, -42);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1536, 1536);
  sun.shadow.camera.left = -72;
  sun.shadow.camera.right = 72;
  sun.shadow.camera.top = 55;
  sun.shadow.camera.bottom = -55;
  sun.shadow.camera.near = 8;
  sun.shadow.camera.far = 130;
  sun.shadow.bias = -0.00018;
  scene.add(sun);
}

export function createBallVisual(): THREE.Group {
  const ball = new THREE.Group();
  ball.name = 'Panelled match ball';
  const sphere = new THREE.Mesh(
    new THREE.IcosahedronGeometry(BALL_RADIUS, 2),
    new THREE.MeshStandardMaterial({ color: 0xf3f0df, roughness: 0.6, metalness: 0.02 }),
  );
  sphere.castShadow = true;
  ball.add(sphere);
  const patchGeometry = new THREE.CircleGeometry(BALL_RADIUS * 0.23, 5);
  const patchMaterial = new THREE.MeshStandardMaterial({ color: 0x182127, roughness: 0.75, side: THREE.DoubleSide });
  const directions = [
    new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, -1, 0),
    new THREE.Vector3(1, 0, 0), new THREE.Vector3(-1, 0, 0),
    new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 0, -1),
    new THREE.Vector3(1, 1, 1).normalize(), new THREE.Vector3(-1, 1, -1).normalize(),
    new THREE.Vector3(1, -1, -1).normalize(), new THREE.Vector3(-1, -1, 1).normalize(),
  ];
  for (const direction of directions) {
    const patch = new THREE.Mesh(patchGeometry, patchMaterial);
    patch.position.copy(direction).multiplyScalar(BALL_RADIUS * 1.006);
    patch.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), direction);
    ball.add(patch);
  }
  return ball;
}
