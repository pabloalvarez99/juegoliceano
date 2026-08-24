import * as THREE from 'three';
import type { PlayerDef, TeamSetup } from '@futbol/core';
import type { RenderPlayer } from './interpolate.js';
import { createPose, solvePose } from './pose.js';
import type { LimbPose, PlayerPose } from './pose.js';

const torsoGeometry = new THREE.CapsuleGeometry(0.28, 0.62, 3, 7);
const headGeometry = new THREE.IcosahedronGeometry(0.21, 1);
const upperLimbGeometry = new THREE.CapsuleGeometry(0.085, 0.38, 2, 6);
const lowerLimbGeometry = new THREE.CapsuleGeometry(0.073, 0.34, 2, 6);
const shortsGeometry = new THREE.BoxGeometry(0.49, 0.3, 0.34, 1, 1, 1);
const bootGeometry = new THREE.BoxGeometry(0.14, 0.11, 0.3);
const noseGeometry = new THREE.ConeGeometry(0.055, 0.11, 5);

interface LimbRig {
  pivot: THREE.Group;
  joint: THREE.Group;
}

export interface PlayerRig {
  root: THREE.Group;
  body: THREE.Group;
  torso: THREE.Mesh;
  head: THREE.Group;
  armL: LimbRig;
  armR: LimbRig;
  legL: LimbRig;
  legR: LimbRig;
  pose: PlayerPose;
  keeper: boolean;
}

function material(color: string, roughness = 0.78): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, roughness, metalness: 0.015 });
}

function createLimb(
  upperMaterial: THREE.Material,
  lowerMaterial: THREE.Material,
  bootMaterial: THREE.Material | null,
): LimbRig {
  const pivot = new THREE.Group();
  const upper = new THREE.Mesh(upperLimbGeometry, upperMaterial);
  upper.position.y = -0.28;
  upper.castShadow = true;
  pivot.add(upper);
  const joint = new THREE.Group();
  joint.position.y = -0.56;
  const lower = new THREE.Mesh(lowerLimbGeometry, lowerMaterial);
  lower.position.y = -0.25;
  lower.castShadow = true;
  joint.add(lower);
  if (bootMaterial) {
    const boot = new THREE.Mesh(bootGeometry, bootMaterial);
    boot.position.set(0, -0.48, 0.08);
    boot.castShadow = true;
    joint.add(boot);
  }
  pivot.add(joint);
  return { pivot, joint };
}

function numberTexture(number: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 96;
  canvas.height = 128;
  const context = canvas.getContext('2d');
  if (context) {
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.fillStyle = 'rgba(0,0,0,.72)';
    context.font = '900 78px Arial Narrow, sans-serif';
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.strokeStyle = 'rgba(255,255,255,.92)';
    context.lineWidth = 11;
    context.strokeText(String(number), 48, 65);
    context.fillText(String(number), 48, 65);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 2;
  return texture;
}

export function createPlayerRig(setup: TeamSetup, def: PlayerDef): PlayerRig {
  const keeper = def.position === 'GK';
  const shirtColor = keeper ? setup.colors.keeper : setup.colors.primary;
  const shirt = material(shirtColor);
  const secondary = material(setup.colors.secondary);
  const skin = material(def.id.charCodeAt(def.id.length - 1) % 3 === 0 ? '#8a5037' : '#c98962', 0.9);
  const sock = keeper ? shirt : secondary;
  const boots = material('#151a1e', 0.55);

  const root = new THREE.Group();
  root.name = `${setup.shortName} ${def.shirt} ${def.name}`;
  const body = new THREE.Group();
  body.position.y = 1.12;
  root.add(body);

  const torso = new THREE.Mesh(torsoGeometry, shirt);
  torso.scale.set(1.08, 1, 0.85);
  torso.castShadow = true;
  body.add(torso);
  const shorts = new THREE.Mesh(shortsGeometry, secondary);
  shorts.position.y = -0.54;
  shorts.castShadow = true;
  body.add(shorts);

  const number = new THREE.Mesh(
    new THREE.PlaneGeometry(0.31, 0.42),
    new THREE.MeshBasicMaterial({ map: numberTexture(def.shirt), transparent: true, depthWrite: false }),
  );
  number.position.set(0, 0.08, -0.247);
  number.rotation.y = Math.PI;
  body.add(number);

  const head = new THREE.Group();
  head.position.y = 0.76;
  const skull = new THREE.Mesh(headGeometry, skin);
  skull.scale.set(0.88, 1.08, 0.93);
  skull.castShadow = true;
  head.add(skull);
  const hair = new THREE.Mesh(new THREE.SphereGeometry(0.195, 7, 4, 0, Math.PI * 2, 0, Math.PI / 2), material('#29201c', 0.94));
  hair.position.y = 0.08;
  hair.castShadow = true;
  head.add(hair);
  const nose = new THREE.Mesh(noseGeometry, skin);
  nose.rotation.x = Math.PI / 2;
  nose.position.set(0, 0, 0.21);
  head.add(nose);
  body.add(head);

  const armL = createLimb(shirt, skin, null);
  const armR = createLimb(shirt, skin, null);
  armL.pivot.position.set(-0.35, 0.34, 0);
  armR.pivot.position.set(0.35, 0.34, 0);
  body.add(armL.pivot, armR.pivot);

  const legL = createLimb(secondary, sock, boots);
  const legR = createLimb(secondary, sock, boots);
  legL.pivot.position.set(-0.15, -0.62, 0);
  legR.pivot.position.set(0.15, -0.62, 0);
  body.add(legL.pivot, legR.pivot);

  if (keeper) {
    const gloveMaterial = material('#f5f4e9', 0.65);
    for (const arm of [armL, armR]) {
      const glove = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.17, 0.11), gloveMaterial);
      glove.position.y = -0.49;
      arm.joint.add(glove);
    }
  }

  return {
    root, body, torso, head, armL, armR, legL, legR,
    pose: createPose(), keeper,
  };
}

function applyLimb(rig: LimbRig, pose: LimbPose, side: -1 | 1): void {
  rig.pivot.rotation.set(-pose.swing, 0, side * pose.spread);
  rig.joint.rotation.x = -pose.bend;
}

export function updatePlayerRig(rig: PlayerRig, state: RenderPlayer, time: number): void {
  const forwardX = Math.cos(state.facing);
  const forwardZ = Math.sin(state.facing);
  const lateral = -state.vx * forwardZ + state.vz * forwardX;
  const pose = solvePose({
    anim: state.anim,
    phase: state.animPhase,
    speed: state.speed,
    turnRate: state.turnRate,
    lateral,
    time,
    hasBall: state.hasBall,
  }, rig.pose);
  rig.root.visible = state.onPitch;
  rig.root.position.set(state.x, pose.rootY, state.z);
  rig.root.rotation.y = Math.PI / 2 - state.facing + pose.yaw;
  rig.body.rotation.set(pose.lean, 0, -pose.bank);
  rig.torso.rotation.y = pose.torsoTwist;
  rig.head.rotation.set(pose.headPitch, -pose.headYaw, 0);
  applyLimb(rig.armL, pose.armL, -1);
  applyLimb(rig.armR, pose.armR, 1);
  applyLimb(rig.legL, pose.legL, -1);
  applyLimb(rig.legR, pose.legR, 1);
}

export function disposePlayerRig(rig: PlayerRig): void {
  rig.root.traverse((node) => {
    if (!(node instanceof THREE.Mesh)) return;
    const materials = Array.isArray(node.material) ? node.material : [node.material];
    for (const mat of materials) {
      if (mat instanceof THREE.MeshBasicMaterial && mat.map) mat.map.dispose();
      mat.dispose();
    }
  });
}
