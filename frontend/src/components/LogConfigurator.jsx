// src/components/LogConfigurator.jsx
'use client';

import { useCallback, useEffect, useMemo, useRef, useState, Suspense } from 'react';
import Link from 'next/link';
import { Canvas, useFrame } from '@react-three/fiber';
import { OrbitControls, Center, Grid, Html, Outlines, Text } from '@react-three/drei';
import * as THREE from 'three';
import { Truck, RefreshCw, Navigation, AlertTriangle, MousePointer2, Download, Box, Table2, Palette, RotateCw, Scissors, Cylinder as CylinderIcon, Square, Link2, Check, ShoppingBag } from 'lucide-react';
import { useTheme } from '@/components/Providers';
import { useCart } from '@/Context/CartContext';
import { useCurrency } from '@/Context/CurrencyContext';
import { useSpecies } from '@/lib/species';
import { quotedLineLabel, useQuote } from '@/lib/useQuote';
import { getWoodSwatch, getWoodTexture } from '@/lib/woodGrain';
import { encodeConfig, decodeConfig } from '@/lib/shareConfig';
import {
  getBounds,
  polygonArea,
  polygonSignedArea,
  plankBoardFeet,
  plankDimensions,
  plankToPiece,
  roundBoardFeet,
  FT_PER_UNIT_LENGTH,
  IN_PER_UNIT_THICKNESS,
  IN_PER_UNIT_WIDTH,
} from '@/lib/pricing';

// --- CONFIGURATION ---
// Scene units: length 1 = 6 in, width 1 = 12 in, thickness 1 = 10 in (see lib/pricing).
const DEFAULT_SPECIES = 'walnut';

const STANDARD_SIZES = [
  { label: '2x4', w: 3.5, t: 1.5 },
  { label: '2x6', w: 5.5, t: 1.5 },
  { label: '4x4', w: 3.5, t: 3.5 },
  { label: '1x6', w: 5.5, t: 0.75 },
  { label: '1x12', w: 11.25, t: 0.75 },
];

const rectPoints = (halfW, halfL) => [
  { x: -halfW, y: -halfL }, { x: halfW, y: -halfL }, { x: halfW, y: halfL }, { x: -halfW, y: halfL },
];
const makeMasterPlank = () => ({
  id: 'master', points: rectPoints(1, 2), thickness: 0.2, x: 0, z: 0, type: 'plank', rotation: [0, 0, 0], cutReadyAt: 0,
});
// A log's top-view outline is as wide as its diameter.
const logHalfWidth = (thickness) => (thickness * IN_PER_UNIT_THICKNESS) / IN_PER_UNIT_WIDTH / 2;

const readSharedConfig = () => {
  if (typeof window === 'undefined') return null;
  const encoded = new URLSearchParams(window.location.search).get('cfg');
  return encoded ? decodeConfig(encoded) : null;
};

const EXPLOSION_MS = 1500;

// --- GEOMETRY UTILS ---
const EPSILON = 1e-6;
const POINT_EPS = 1e-4;
const MIN_PIECE_AREA = 0.03;

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

const almostEqual = (a, b, eps = EPSILON) => Math.abs(a - b) <= eps;

const pointsEqual = (a, b, eps = POINT_EPS) =>
  almostEqual(a.x, b.x, eps) && almostEqual(a.y, b.y, eps);

const roundPoint = (p, digits = 6) => {
  const f = 10 ** digits;
  return { x: Math.round(p.x * f) / f, y: Math.round(p.y * f) / f };
};

const getCentroid = (points) => {
    let cx = 0, cy = 0;
    points.forEach(p => { cx += p.x; cy += p.y; });
    return { x: cx / points.length, y: cy / points.length };
};

const getIntersectionLineInfinite = (line1, line2, seg1, seg2) => {
    const x1 = line1.x, y1 = line1.y, x2 = line2.x, y2 = line2.y;
    const x3 = seg1.x, y3 = seg1.y, x4 = seg2.x, y4 = seg2.y;
    const denom = (y4 - y3) * (x2 - x1) - (x4 - x3) * (y2 - y1);
    if (Math.abs(denom) < EPSILON) return null;
    const ua = ((x4 - x3) * (y1 - y3) - (y4 - y3) * (x1 - x3)) / denom;
    const ub = ((x2 - x1) * (y1 - y3) - (y2 - y1) * (x1 - x3)) / denom;
    if (ub >= -EPSILON && ub <= 1 + EPSILON) return roundPoint({ x: x1 + ua * (x2 - x1), y: y1 + ua * (y2 - y1) });
    return null;
};

const isLeft = (a, b, c) => ((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)) > 0;

const removeSequentialDuplicates = (points) => {
  if (points.length === 0) return points;
  const out = [roundPoint(points[0])];
  for (let i = 1; i < points.length; i++) {
    const rounded = roundPoint(points[i]);
    if (!pointsEqual(rounded, out[out.length - 1])) {
      out.push(rounded);
    }
  }
  if (out.length > 1 && pointsEqual(out[0], out[out.length - 1])) {
    out.pop();
  }
  return out;
};

const removeCollinear = (points) => {
  if (points.length < 4) return points;
  const out = [];
  for (let i = 0; i < points.length; i++) {
    const prev = points[(i - 1 + points.length) % points.length];
    const curr = points[i];
    const next = points[(i + 1) % points.length];
    const cross = (curr.x - prev.x) * (next.y - curr.y) - (curr.y - prev.y) * (next.x - curr.x);
    if (Math.abs(cross) > POINT_EPS) out.push(curr);
  }
  return out;
};

const normalizePolygon = (points) => {
  let poly = removeSequentialDuplicates(points);
  poly = removeCollinear(poly);
  if (poly.length < 3) return null;
  if (polygonArea(poly) < MIN_PIECE_AREA) return null;
  if (polygonSignedArea(poly) < 0) poly = [...poly].reverse();
  return poly;
};

const slicePolygon = (points, l1, l2) => {
    const poly1 = [];
    const poly2 = [];
    for (let i = 0; i < points.length; i++) {
        const curr = points[i];
        const next = points[(i + 1) % points.length];
        const intersection = getIntersectionLineInfinite(l1, l2, curr, next);
        if (isLeft(l1, l2, curr)) poly1.push(curr); else poly2.push(curr);
        if (intersection) {
            poly1.push(intersection);
            poly2.push(intersection);
        }
    }
    const n1 = normalizePolygon(poly1);
    const n2 = normalizePolygon(poly2);
    if (!n1 || !n2) return null;
    return [n1, n2];
};

const pointInPolygon = (point, points) => {
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const xi = points[i].x;
    const yi = points[i].y;
    const xj = points[j].x;
    const yj = points[j].y;
    const intersects = ((yi > point.y) !== (yj > point.y)) &&
      (point.x < (xj - xi) * (point.y - yi) / ((yj - yi) || 1e-9) + xi);
    if (intersects) inside = !inside;
  }
  return inside;
};

const countLinePolygonIntersections = (points, l1, l2) => {
  const intersections = [];
  for (let i = 0; i < points.length; i++) {
    const curr = points[i];
    const next = points[(i + 1) % points.length];
    const intersection = getIntersectionLineInfinite(l1, l2, curr, next);
    if (!intersection) continue;
    if (!intersections.some((p) => pointsEqual(p, intersection))) {
      intersections.push(intersection);
    }
  }
  return intersections.length;
};

const makePieceId = () => {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return Math.random().toString(36).slice(2);
};

// --- COMPONENTS ---

function IndianTruck({ children, innerRef }) {
  return (
    <group position={[0, -1.5, 0]} scale={0.8}>
        <mesh position={[0, 0.5, 0]}><boxGeometry args={[2.5, 0.5, 8]} /><meshStandardMaterial color="#1a1a1a" /></mesh>
        <Wheel position={[-1.3, 0.5, 2.5]} /><Wheel position={[1.3, 0.5, 2.5]} />
        <Wheel position={[-1.3, 0.5, -2]} /><Wheel position={[1.3, 0.5, -2]} />
        <Wheel position={[-1.3, 0.5, -3.2]} /><Wheel position={[1.3, 0.5, -3.2]} />
        <group position={[0, 1.8, 2.8]}>
            <mesh><boxGeometry args={[2.4, 2.2, 2]} /><meshStandardMaterial color="#FF9933" /></mesh>
            <mesh position={[0, 0.2, 1.01]}><planeGeometry args={[2.2, 0.8]} /><meshStandardMaterial color="#88CCFF" roughness={0.2} /></mesh>
        </group>
        <group position={[0, 1.6, -1.5]}>
            <mesh position={[0, 0, 0]}><boxGeometry args={[2.4, 0.2, 6]} /><meshStandardMaterial color="#5C4033" /></mesh>
            <group position={[0, 0.5, -3]}>
                <mesh><boxGeometry args={[2.4, 1, 0.1]} /><meshStandardMaterial color="#FFD700" /></mesh>
                <Text position={[0, 0, -0.06]} rotation={[0, Math.PI, 0]} fontSize={0.4} color="red">HORN OK PLEASE</Text>
            </group>
        </group>
        <group ref={innerRef} position={[0, 2, -1.5]}>{children}</group>
    </group>
  );
}

function Wheel({ position }) {
  return (
    <mesh position={position} rotation={[0, 0, Math.PI / 2]}>
        <cylinderGeometry args={[0.5, 0.5, 0.4, 16]} /><meshStandardMaterial color="#111" />
        <mesh position={[0, 0.1, 0]}><cylinderGeometry args={[0.2, 0.2, 0.42, 16]} /><meshStandardMaterial color="#ddd" /></mesh>
    </mesh>
  );
}

function Floor() {
  return (
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -2, 0]} receiveShadow>
      <planeGeometry args={[100, 100]} />
      <shadowMaterial opacity={0.2} />
    </mesh>
  );
}

// Intersect the pointer ray with the horizontal plane y = `height` in the
// local space of `parent`, returning a point in that local space (or null).
// Working in local space keeps the saw and dragged pieces under the cursor
// even though <Center> and the truck shift and scale their contents.
const scratchPlane = new THREE.Plane();
const scratchPoint = new THREE.Vector3();
const scratchNormal = new THREE.Matrix3();
function pointerOnLocalPlane(raycaster, parent, height) {
  parent.updateWorldMatrix(true, false);
  scratchPlane.set(new THREE.Vector3(0, 1, 0), -height);
  scratchPlane.applyMatrix4(parent.matrixWorld, scratchNormal.getNormalMatrix(parent.matrixWorld));
  if (!raycaster.ray.intersectPlane(scratchPlane, scratchPoint)) return null;
  return parent.worldToLocal(scratchPoint.clone());
}

// A constant array, so React re-renders never snap the saw back to the start.
const SAW_START = [0, 1, 0];

function RCDrivingSaw({ active, posRef, sawRotation, onClickToCut }) {
  const sawRef = useRef();
  const bladeRef = useRef();

  // Position lives in a ref: updating React state every frame re-rendered the
  // whole configurator 60 times a second.
  useFrame((state, delta) => {
    if (!active || !sawRef.current?.parent) return;
    const target = pointerOnLocalPlane(state.raycaster, sawRef.current.parent, 1);
    if (!target) return;
    const currentPos = sawRef.current.position;
    currentPos.x = THREE.MathUtils.lerp(currentPos.x, target.x, Math.min(1, delta * 5));
    currentPos.z = THREE.MathUtils.lerp(currentPos.z, target.z, Math.min(1, delta * 5));
    const dx = target.x - currentPos.x;
    const dz = target.z - currentPos.z;
    if (Math.abs(dx) > 0.01 || Math.abs(dz) > 0.01) {
      sawRef.current.rotation.y = THREE.MathUtils.lerp(sawRef.current.rotation.y, Math.atan2(dx, dz), Math.min(1, delta * 10));
    }
    if (bladeRef.current) bladeRef.current.rotation.y -= delta * 30;
    posRef.current = { x: currentPos.x, z: currentPos.z };
  });

  if (!active) return null;
  return (
    <>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 1, 0]} onClick={onClickToCut} visible={false}>
        <planeGeometry args={[100, 100]} /><meshBasicMaterial />
      </mesh>
      <group ref={sawRef} position={SAW_START}>
        <mesh position={[0, 0.3, 0]} castShadow><boxGeometry args={[0.3, 0.4, 0.6]} /><meshStandardMaterial color="#222" /></mesh>
        <group rotation={[0, sawRotation, 0]}>
          <mesh position={[0, 0.6, -0.2]} rotation={[-Math.PI / 4, 0, 0]}><capsuleGeometry args={[0.05, 0.4]} /><meshStandardMaterial color="#ff6600" /></mesh>
          <mesh ref={bladeRef} position={[0, 0, 0]} rotation={[0, 0, Math.PI / 2]}>
            <cylinderGeometry args={[0.5, 0.5, 0.02, 32]} /><meshStandardMaterial color="#ccc" metalness={0.8} roughness={0.2} />
            <mesh><cylinderGeometry args={[0.52, 0.52, 0.02, 24]} /><meshStandardMaterial color="#555" wireframe /></mesh>
          </mesh>
          <mesh rotation={[Math.PI / 2, 0, 0]} position={[0, -0.9, 0]}><planeGeometry args={[0.02, 3]} /><meshBasicMaterial color="red" opacity={0.5} transparent /></mesh>
        </group>
        <Html position={[0, 1, 0]} center><div className="bg-black/80 text-white text-[10px] font-bold px-2 py-1 rounded shadow-lg whitespace-nowrap pointer-events-none">CLICK TO CUT</div></Html>
      </group>
    </>
  );
}

function WoodExplosion({ position, color }) {
  const count = 30;
  const meshRef = useRef();
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const particles = useRef([]);
  const done = useRef(false);

  useEffect(() => {
    particles.current = new Array(count).fill(0).map(() => ({
      pos: new THREE.Vector3(position[0], position[1], position[2]),
      vel: new THREE.Vector3((Math.random() - 0.5) * 2, Math.random() * 3, (Math.random() - 0.5) * 2),
      rot: new THREE.Vector3(Math.random(), Math.random(), Math.random()),
      life: 1.0,
    }));
    done.current = false;
  }, [position]);

  useFrame((state, delta) => {
    if (!meshRef.current || done.current) return;
    let alive = 0;
    particles.current.forEach((p, i) => {
      if (p.life > 0) {
        alive += 1;
        p.vel.y -= delta * 10;
        p.pos.addScaledVector(p.vel, delta);
        p.rot.x += delta * 5;
        p.life -= delta * 1.5;
        dummy.position.copy(p.pos);
        dummy.rotation.set(p.rot.x, p.rot.y, p.rot.z);
        dummy.scale.setScalar(Math.max(0, p.life) * 0.5);
      } else {
        dummy.scale.set(0, 0, 0);
      }
      dummy.updateMatrix();
      meshRef.current.setMatrixAt(i, dummy.matrix);
    });
    meshRef.current.instanceMatrix.needsUpdate = true;
    if (alive === 0 && particles.current.length) done.current = true;
  });

  return (
    <instancedMesh ref={meshRef} args={[null, null, count]}>
      <boxGeometry args={[0.08, 0.08, 0.08]} />
      <meshStandardMaterial color={color || '#C19A6B'} />
    </instancedMesh>
  );
}

const DimensionLabels = ({ plank, w, d }) => {
  const isLog = plank.type === 'log';
  const { lengthFt, widthIn } = plankDimensions(plank);
  return (
    <group position={[0, plank.thickness + (isLog ? 0.6 : 0.2), 0]}>
      <Text position={[0, 0, -d / 2 - 0.2]} rotation={[-Math.PI / 2, 0, 0]} fontSize={0.3} color="white" anchorX="center" anchorY="middle" outlineWidth={0.02} outlineColor="black">
        {lengthFt.toFixed(1)}&apos;
      </Text>
      <Text position={[w / 2 + 0.2, 0, 0]} rotation={[-Math.PI / 2, 0, -Math.PI / 2]} fontSize={0.3} color="white" anchorX="center" anchorY="middle" outlineWidth={0.02} outlineColor="black">
        {widthIn.toFixed(1)}&quot;
      </Text>
    </group>
  );
};

function HybridPlank({ data, isSelected, isDragging, onSelect, onToggleDrag, onCommitMove, sawActive, species }) {
  const groupRef = useRef();
  const dragPos = useRef(null);
  const commitRef = useRef(onCommitMove);
  const isLog = data.type === 'log';
  const rotation = data.rotation || [0, 0, 0];
  // Same array between renders, so a re-render mid-drag does not move the piece back.
  const position = useMemo(() => [data.x, 0, data.z], [data.x, data.z]);

  useEffect(() => { commitRef.current = onCommitMove; }, [onCommitMove]);

  const shape = useMemo(() => {
    const s = new THREE.Shape();
    if (data.points && data.points.length > 0) {
      s.moveTo(data.points[0].x, data.points[0].y);
      for (let i = 1; i < data.points.length; i++) s.lineTo(data.points[i].x, data.points[i].y);
      s.closePath();
    }
    return s;
  }, [data.points]);

  // One cached texture per species, shared by every piece.
  const texture = useMemo(() => getWoodTexture(species), [species]);
  const bounds = useMemo(() => getBounds(data.points), [data.points]);

  // While dragging, move the object directly and save the position to state
  // once, when the drag ends.
  useFrame((state) => {
    if (!isDragging || sawActive || !groupRef.current?.parent) return;
    const target = pointerOnLocalPlane(state.raycaster, groupRef.current.parent, 0);
    if (!target) return; // pointer ray misses the floor: stay put
    groupRef.current.position.x = target.x;
    groupRef.current.position.z = target.z;
    dragPos.current = { x: target.x, z: target.z };
  });

  useEffect(() => {
    if (!isDragging) return undefined;
    return () => {
      if (dragPos.current) commitRef.current(data.id, dragPos.current);
      dragPos.current = null;
    };
  }, [isDragging, data.id]);

  // Reset the cursor if this piece disappears while hovered (e.g. it was cut).
  useEffect(() => () => { document.body.style.cursor = 'auto'; }, []);

  const material = (
    <meshStandardMaterial
      map={texture}
      emissive={isSelected ? '#aa4400' : '#000000'}
      emissiveIntensity={isSelected ? 0.2 : 0}
      roughness={species.roughness ?? 0.7}
    />
  );

  const extrudeSettings = { depth: data.thickness, bevelEnabled: true, bevelSegments: 2, steps: 1, bevelSize: 0.01, bevelThickness: 0.01 };
  return (
    <group
      ref={groupRef}
      position={position}
      rotation={[rotation[0], rotation[1], rotation[2]]}
      onClick={(e) => {
        if (sawActive) return;
        e.stopPropagation();
        onSelect(data.id);
        onToggleDrag(data.id);
      }}
      onPointerOver={() => !sawActive && (document.body.style.cursor = isDragging ? 'grabbing' : 'grab')}
      onPointerOut={() => (document.body.style.cursor = 'auto')}
    >
      {isLog ? (
        <mesh rotation={[Math.PI / 2, 0, 0]} castShadow receiveShadow>
          <cylinderGeometry args={[data.thickness / 2, data.thickness / 2, bounds.d, 32]} />
          {material}
          {isSelected && <Outlines thickness={0.05} color="orange" />}
        </mesh>
      ) : (
        <mesh rotation={[Math.PI / 2, 0, 0]} position={[0, 0, 0]} castShadow receiveShadow>
          <extrudeGeometry args={[shape, extrudeSettings]} />
          {material}
          {isSelected && <Outlines thickness={0.05} color="orange" />}
        </mesh>
      )}
      {isSelected && <DimensionLabels plank={data} w={bounds.w} d={bounds.d} />}
    </group>
  );
}

function LoadingFallback() {
  return <Html center><div className="text-stone-500 font-bold animate-pulse">Loading Assets...</div></Html>;
}

// --- MAIN COMPONENT ---
export default function LogConfigurator() {
  // Since this component only renders in the browser (ssr: false), a shared
  // design in the address bar can be read straight into the first render.
  const [shared] = useState(readSharedConfig);
  const [viewMode, setViewMode] = useState(shared?.viewMode || 'studio');
  const [activeWoodType, setActiveWoodType] = useState(shared?.species || DEFAULT_SPECIES);
  const [draggingId, setDraggingId] = useState(null);
  const [debugOpen, setDebugOpen] = useState(false);
  const [planks, setPlanks] = useState(() => shared?.planks || [makeMasterPlank()]);
  const [selectedId, setSelectedId] = useState(null);
  const [notice, setNotice] = useState(shared ? 'Loaded a shared design.' : '');

  const [sawActive, setSawActive] = useState(false);
  const sawPosRef = useRef({ x: 0, z: 0 });
  const [sawRotation, setSawRotation] = useState(0);
  const [explosions, setExplosions] = useState([]);
  const [errorMsg, setErrorMsg] = useState('');
  const [lastCutSummary, setLastCutSummary] = useState({ cutCount: 0, cooldownSkips: 0, invalidSlices: 0, token: 0 });
  const [cutToken, setCutToken] = useState(0);
  const [shareState, setShareState] = useState({ status: 'idle', url: '' });
  const [addedLineId, setAddedLineId] = useState(null);

  const sceneRef = useRef();
  const planksParentRef = useRef();
  const timers = useRef(new Set());

  const { darkMode } = useTheme();
  const { addCustomToCart } = useCart();
  const { currency, status: currencyStatus, formatMoney } = useCurrency();
  const speciesList = useSpecies();
  const species = speciesList.find((s) => s.key === activeWoodType)
    || speciesList.find((s) => s.key === DEFAULT_SPECIES)
    || speciesList[0];

  const later = useCallback((fn, ms) => {
    const id = setTimeout(() => {
      timers.current.delete(id);
      fn();
    }, ms);
    timers.current.add(id);
  }, []);

  useEffect(() => {
    const pending = timers.current;
    return () => pending.forEach(clearTimeout);
  }, []);

  // A shared link has been read; tidy the address bar so later edits are not
  // confused with the shared version.
  useEffect(() => {
    if (!shared) return;
    const url = new URL(window.location.href);
    url.searchParams.delete('cfg');
    window.history.replaceState(window.history.state, '', url.toString());
    document.getElementById('sawmill')?.scrollIntoView({ block: 'start' });
  }, [shared]);

  // Board feet are measured here for display; the price is asked from the
  // server for exactly the design the cart would send. Cutting a piece keeps
  // the same wood, so the price does not change when you cut.
  const totalBoardFeet = useMemo(() => roundBoardFeet(planks.reduce((sum, p) => sum + plankBoardFeet(p), 0)), [planks]);
  const customItem = useMemo(() => (planks.length ? {
    species: species.key, source: 'configurator', label: 'Sawmill design', pieces: planks.map(plankToPiece),
  } : null), [planks, species.key]);
  const quoteItems = useMemo(() => (customItem ? [{ kind: 'custom', quantity: 1, ...customItem }] : []), [customItem]);
  const priced = useQuote(quoteItems, currency, { enabled: currencyStatus !== 'loading' });
  const pricedLine = (priced.quote || priced.lastQuote)?.items?.[0];

  const activePlank = selectedId ? planks.find((p) => p.id === selectedId) : planks[0];

  useEffect(() => {
    document.body.style.cursor = draggingId ? 'grabbing' : 'auto';
    return () => { document.body.style.cursor = 'auto'; };
  }, [draggingId]);

  const targetId = () => selectedId || (planks.length > 0 ? planks[0].id : null);

  const setProfile = (type) => {
    const id = targetId();
    if (!id) return;
    setPlanks((prev) => prev.map((p) => {
      if (p.id !== id) return p;
      const thickness = type === 'log' ? 1.0 : 0.2;
      const halfW = type === 'log' ? logHalfWidth(thickness) : 1;
      return { ...p, points: rectPoints(halfW, 2), thickness, type, rotation: [0, 0, 0] };
    }));
  };

  const applyPreset = (preset) => {
    const id = targetId();
    if (!id) return;
    setPlanks((prev) => prev.map((p) => {
      if (p.id !== id) return p;
      const currentLength = getBounds(p.points).d || 4.0;
      const newPoints = rectPoints(preset.w / IN_PER_UNIT_WIDTH / 2, currentLength / 2);
      return { ...p, thickness: preset.t / IN_PER_UNIT_THICKNESS, points: newPoints, type: 'plank' };
    }));
  };

  const handleDimChange = (axis, newVal) => {
    const id = targetId();
    if (!id) return;
    const value = Number(newVal);
    if (!(value > 0)) return;
    setPlanks((prev) => prev.map((p) => {
      if (p.id !== id) return p;
      const bounds = getBounds(p.points);
      if (axis === 'thickness') {
        if (p.type === 'log') {
          // Keep the outline as wide as the log's diameter.
          const scaleX = (logHalfWidth(value) * 2) / (bounds.w || 1);
          return { ...p, thickness: value, points: p.points.map((pt) => ({ x: pt.x * scaleX, y: pt.y })) };
        }
        return { ...p, thickness: value };
      }
      let scaleX = 1, scaleY = 1;
      if (axis === 'width') scaleX = value / (bounds.w || 1);
      if (axis === 'length') scaleY = value / (bounds.d || 1);
      return { ...p, points: p.points.map((pt) => ({ x: pt.x * scaleX, y: pt.y * scaleY })) };
    }));
  };

  const commitMove = useCallback((id, pos) => {
    setPlanks((prev) => prev.map((pl) => (pl.id === id ? { ...pl, ...pos } : pl)));
  }, []);
  const toggleDrag = useCallback((id) => setDraggingId((prev) => (prev === id ? null : id)), []);

  const describePiece = (p) => {
    const { lengthFt, widthIn, thicknessIn } = plankDimensions(p);
    if (p.type === 'log') return `${lengthFt.toFixed(1)}' × ${thicknessIn.toFixed(1)}" dia.`;
    return `${lengthFt.toFixed(1)}' × ${widthIn.toFixed(1)}" × ${thicknessIn.toFixed(1)}"`;
  };
  const pieceLabel = (p) => (p.type === 'log' ? 'Round log' : p.type === 'custom' ? 'Log slab' : (p.points.length > 4 ? 'Custom slab' : 'Plank'));

  const downloadCSV = () => {
    const header = ['Piece', 'Type', 'Length (ft)', 'Width (in)', 'Thickness (in)', 'Board feet'];
    const rows = planks.map((p, i) => {
      const { lengthFt, widthIn, thicknessIn } = plankDimensions(p);
      return [`#${i + 1}`, pieceLabel(p), lengthFt.toFixed(2), widthIn.toFixed(2), thicknessIn.toFixed(2), plankBoardFeet(p).toFixed(3)];
    });
    rows.push(['Total', species.name, '', '', '', totalBoardFeet.toFixed(3)]);
    const csv = [header, ...rows].map((row) => row.join(',')).join('\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'timber_cut_list.csv';
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  const buildShareUrl = () => {
    const url = new URL(window.location.href);
    url.hash = 'sawmill';
    url.searchParams.set('cfg', encodeConfig({ species: species.key, viewMode, planks }));
    return url.toString();
  };

  const copyShareLink = async () => {
    const url = buildShareUrl();
    try {
      await navigator.clipboard.writeText(url);
      setShareState({ status: 'copied', url });
      later(() => setShareState((s) => (s.status === 'copied' ? { status: 'idle', url: '' } : s)), 2500);
    } catch {
      // Clipboard blocked: show the link so it can be copied by hand.
      setShareState({ status: 'manual', url });
    }
  };

  const addToCart = () => {
    if (!customItem) return;
    const lineId = addCustomToCart({
      name: `Sawmill design (${species.name})`,
      summary: `${planks.length} piece${planks.length === 1 ? '' : 's'} · ${totalBoardFeet.toFixed(2)} board ft`,
      custom: customItem,
    });
    setAddedLineId(lineId);
    later(() => setAddedLineId(null), 4000);
  };

  const attemptCut = () => {
    const nextCutToken = cutToken + 1;
    setCutToken(nextCutToken);

    // The saw lives in the scene group; in truck view the pieces sit inside
    // the (moved and scaled) truck. Express the saw in the pieces' frame.
    const saw = sawPosRef.current;
    let x = saw.x, z = saw.z;
    if (sceneRef.current && planksParentRef.current) {
      const world = sceneRef.current.localToWorld(new THREE.Vector3(saw.x, 1, saw.z));
      const local = planksParentRef.current.worldToLocal(world);
      x = local.x;
      z = local.z;
    }

    const dx = Math.sin(sawRotation);
    const dy = Math.cos(sawRotation);
    const lineStart = { x: x - dx * 20, y: z - dy * 20 };
    const lineEnd = { x: x + dx * 20, y: z + dy * 20 };
    const nx = -dy;
    const ny = dx;
    const nextPlanks = [];
    const newExplosions = [];
    let cutCount = 0;
    let cooldownSkips = 0;
    let invalidSlices = 0;

    for (const plank of planks) {
      if ((plank.cutReadyAt || 0) > nextCutToken) {
        nextPlanks.push(plank);
        cooldownSkips += 1;
        continue;
      }

      const localSaw = { x: x - plank.x, y: z - plank.z };
      const l1 = { x: lineStart.x - plank.x, y: lineStart.y - plank.z };
      const l2 = { x: lineEnd.x - plank.x, y: lineEnd.y - plank.z };
      const hits = countLinePolygonIntersections(plank.points, l1, l2);
      const containsSaw = pointInPolygon(localSaw, plank.points);

      if (hits < 2 && !containsSaw) {
        nextPlanks.push(plank);
        continue;
      }

      // slicePolygon already returns normalised polygons.
      const result = slicePolygon(plank.points, l1, l2);
      if (!result) {
        nextPlanks.push(plank);
        invalidSlices += 1;
        continue;
      }

      const [normalized1, normalized2] = result;
      const c1 = getCentroid(normalized1);
      const c2 = getCentroid(normalized2);
      const newPoints1 = normalized1.map((p) => ({ x: p.x - c1.x, y: p.y - c1.y }));
      const newPoints2 = normalized2.map((p) => ({ x: p.x - c2.x, y: p.y - c2.y }));

      const vec1 = { x: c1.x - localSaw.x, y: c1.y - localSaw.y };
      const dir1 = (vec1.x * nx + vec1.y * ny) >= 0 ? 1 : -1;
      const plankBounds = getBounds(plank.points);
      const splitSize = Math.max(plankBounds.w, plankBounds.d);
      const sep = clamp(0.12 + (plank.thickness * 0.9) + (splitSize * 0.08), 0.22, 0.85);
      const pushX = nx * sep * dir1;
      const pushY = ny * sep * dir1;
      const newType = plank.type === 'log' ? 'custom' : plank.type;

      nextPlanks.push(
        { ...plank, id: makePieceId(), points: newPoints1, x: plank.x + c1.x + pushX, z: plank.z + c1.y + pushY, type: newType, rotation: plank.rotation || [0, 0, 0], cutReadyAt: nextCutToken + 1 },
        { ...plank, id: makePieceId(), points: newPoints2, x: plank.x + c2.x - pushX, z: plank.z + c2.y - pushY, type: newType, rotation: plank.rotation || [0, 0, 0], cutReadyAt: nextCutToken + 1 },
      );
      cutCount += 1;
    }

    setLastCutSummary({ cutCount, cooldownSkips, invalidSlices, token: nextCutToken });
    if (cutCount === 0) {
      setErrorMsg('Missed!');
      later(() => setErrorMsg(''), 1000);
      return;
    }

    const id = `cut-${nextCutToken}`;
    newExplosions.push({ id, pos: [saw.x, 0.5, saw.z], color: species.color });
    setPlanks(nextPlanks);
    setExplosions((prev) => [...prev, ...newExplosions]);
    // Remove each burst once its particles have settled.
    later(() => setExplosions((prev) => prev.filter((ex) => ex.id !== id)), EXPLOSION_MS);
  };

  const resetAll = () => {
    setPlanks([makeMasterPlank()]);
    setExplosions([]);
    setSelectedId(null);
    setDraggingId(null);
    setNotice('');
  };

  const activeDims = activePlank ? plankDimensions(activePlank) : { lengthFt: 4, widthIn: 24, thicknessIn: 2 };
  const isLogActive = activePlank?.type === 'log';

  const renderPlanks = () => planks.map((p) => (
    <HybridPlank
      key={p.id}
      data={p}
      isSelected={selectedId === p.id}
      onSelect={setSelectedId}
      isDragging={draggingId === p.id}
      onToggleDrag={toggleDrag}
      onCommitMove={commitMove}
      sawActive={sawActive}
      species={species}
    />
  ));

  const panel = darkMode ? 'border-stone-700 bg-stone-800' : 'border-stone-200 bg-stone-100';
  const sliderClass = 'w-full accent-orange-600 h-2 bg-stone-200 rounded-lg appearance-none cursor-pointer';

  return (
    <div className={`flex flex-col lg:flex-row lg:h-[850px] rounded-3xl overflow-hidden shadow-2xl border transition-colors duration-500 ${darkMode ? 'bg-stone-900 border-stone-800' : 'bg-stone-100 border-stone-200'}`}>

      {/* LEFT: 3D VIEWPORT */}
      <div className={`relative h-[420px] sm:h-[520px] lg:h-auto lg:flex-1 ${darkMode ? 'bg-stone-800' : 'bg-[#f0f0f0]'}`}>
        <div className="absolute top-4 left-4 right-4 z-10 flex justify-between gap-2 pointer-events-none">
          <div className="flex gap-2 pointer-events-auto">
            <button onClick={() => setViewMode((m) => (m === 'truck' ? 'studio' : 'truck'))} className={`flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-bold shadow-md transition-all ${viewMode === 'truck' ? 'bg-orange-600 text-white' : 'bg-white text-stone-800'}`}><Truck className="w-4 h-4" /> {viewMode === 'truck' ? 'Studio' : 'Truck'}</button>
          </div>
          {notice && (
            <button onClick={() => setNotice('')} className="pointer-events-auto bg-white/95 text-stone-800 text-xs font-semibold px-3 py-2 rounded-xl shadow-md">
              {notice} <span aria-hidden="true">×</span>
            </button>
          )}
        </div>
        {errorMsg && <div className="absolute top-20 left-1/2 -translate-x-1/2 z-20 bg-red-600 text-white px-4 py-2 rounded-full font-bold shadow-lg animate-bounce flex items-center gap-2"><AlertTriangle className="w-4 h-4" /> {errorMsg}</div>}

        <Canvas
          shadows
          camera={{ position: [0, 10, 5], fov: 45 }}
          onPointerMissed={() => {
            if (draggingId) setDraggingId(null);
            else setSelectedId(null);
          }}
        >
          <ambientLight intensity={darkMode ? 0.5 : 0.9} />
          <directionalLight position={[10, 20, 10]} intensity={1.5} castShadow />
          <pointLight position={[-10, 5, -10]} intensity={0.5} />
          <Suspense fallback={<LoadingFallback />}>
            <Center top={viewMode === 'studio'}>
              <group ref={sceneRef}>
                <RCDrivingSaw active={sawActive} posRef={sawPosRef} sawRotation={sawRotation} onClickToCut={attemptCut} />
                {explosions.map((ex) => <WoodExplosion key={ex.id} position={ex.pos} color={ex.color} />)}
                {viewMode === 'truck' ? (
                  <IndianTruck innerRef={planksParentRef}>{renderPlanks()}</IndianTruck>
                ) : (
                  <group ref={planksParentRef}><Floor />{renderPlanks()}</group>
                )}
              </group>
            </Center>
          </Suspense>
          <Grid position={[0, -2, 0]} args={[20, 20]} cellSize={0.5} cellThickness={0.5} cellColor={darkMode ? '#444' : '#ccc'} sectionSize={3} fadeDistance={30} infiniteGrid />
          <OrbitControls makeDefault enabled={!sawActive && !draggingId} minPolarAngle={0} maxPolarAngle={Math.PI / 2.1} target={[0, 0, 0]} />
        </Canvas>
      </div>

      {/* RIGHT: CONTROLS */}
      <div className={`w-full lg:w-96 flex flex-col lg:border-l overflow-hidden ${darkMode ? 'bg-stone-900 border-stone-800 text-white' : 'bg-white border-stone-200'}`}>
        <div className="p-6 border-b flex-shrink-0">
          <h3 className="text-2xl font-serif mb-1">{selectedId ? 'Edit Piece' : 'Master Log'}</h3>
          <p className={`text-sm ${darkMode ? 'text-stone-400' : 'text-stone-500'}`}>{selectedId ? 'Click a piece to pick it up, click again to drop it. Drive the saw to cut.' : 'Set the main dimensions. We mill to order.'}</p>
        </div>

        <div className="flex-1 lg:overflow-y-auto p-6 space-y-8">
          {/* Species */}
          <div>
            <label className="text-xs font-bold uppercase tracking-wider text-stone-500 mb-2 flex items-center gap-2"><Palette className="w-3 h-3" /> Wood species</label>
            <div className="grid grid-cols-5 gap-2" role="radiogroup" aria-label="Wood species">
              {speciesList.map((info) => (
                <button
                  key={info.key}
                  role="radio"
                  aria-checked={species.key === info.key}
                  title={info.price ? `${info.name}: ${formatMoney(info.price)} per board foot` : info.name}
                  aria-label={info.name}
                  onClick={() => setActiveWoodType(info.key)}
                  className={`aspect-square rounded-lg border-2 bg-cover bg-center transition-all ${species.key === info.key ? 'border-orange-500 scale-110 shadow-md' : 'border-transparent hover:scale-105'}`}
                  style={{ backgroundColor: info.color, backgroundImage: `url(${getWoodSwatch(info)})` }}
                />
              ))}
            </div>
            <div className="mt-3 flex justify-between text-sm">
              <span className="font-semibold">{species.name}</span>
              <span className="text-stone-500">{species.price ? `${formatMoney(species.price)} / board ft` : 'Loading price…'}</span>
            </div>
          </div>

          {/* Dimensions */}
          <div>
            <label className="text-xs font-bold uppercase tracking-wider text-stone-500 mb-2 flex items-center gap-2"><Box className="w-3 h-3" /> Dimensions</label>
            <div className="space-y-4">
              <div className="space-y-1">
                <div className="flex justify-between text-xs"><span className="text-stone-500">Length</span><span className="font-mono">{activeDims.lengthFt.toFixed(1)}&apos;</span></div>
                <input aria-label="Length in feet" type="range" min="1.0" max="10.0" step="0.1" value={activeDims.lengthFt} onChange={(e) => handleDimChange('length', e.target.value / FT_PER_UNIT_LENGTH)} className={sliderClass} />
              </div>
              {!isLogActive && (
                <div className="space-y-1">
                  <div className="flex justify-between text-xs"><span className="text-stone-500">Width</span><span className="font-mono">{activeDims.widthIn.toFixed(1)}&quot;</span></div>
                  <input aria-label="Width in inches" type="range" min="1.0" max="40.0" step="0.5" value={activeDims.widthIn} onChange={(e) => handleDimChange('width', e.target.value / IN_PER_UNIT_WIDTH)} className={sliderClass} />
                </div>
              )}
              <div className="space-y-1">
                <div className="flex justify-between text-xs"><span className="text-stone-500">{isLogActive ? 'Diameter' : 'Thickness'}</span><span className="font-mono">{activeDims.thicknessIn.toFixed(1)}&quot;</span></div>
                <input aria-label={isLogActive ? 'Diameter in inches' : 'Thickness in inches'} type="range" min="0.5" max="20.0" step="0.5" value={activeDims.thicknessIn} onChange={(e) => handleDimChange('thickness', e.target.value / IN_PER_UNIT_THICKNESS)} className={sliderClass} />
              </div>
            </div>
          </div>

          {/* Shape Presets */}
          <div>
            <label className="text-xs font-bold uppercase tracking-wider text-stone-500 mb-2 flex items-center gap-2"><Box className="w-3 h-3" /> Shape Presets</label>
            <div className="flex gap-2 mb-3">
              <button onClick={() => setProfile('plank')} className={`flex-1 py-2 flex items-center justify-center gap-2 rounded-lg text-xs font-bold border-2 transition-all ${!isLogActive ? 'border-orange-500 bg-orange-50 text-orange-700' : 'border-transparent bg-stone-100 text-stone-500 dark:bg-stone-800'}`}><Square className="w-4 h-4" /> Plank</button>
              <button onClick={() => setProfile('log')} className={`flex-1 py-2 flex items-center justify-center gap-2 rounded-lg text-xs font-bold border-2 transition-all ${isLogActive ? 'border-orange-500 bg-orange-50 text-orange-700' : 'border-transparent bg-stone-100 text-stone-500 dark:bg-stone-800'}`}><CylinderIcon className="w-4 h-4" /> Round Log</button>
            </div>
            {!isLogActive && (
              <div className="grid grid-cols-3 gap-2 mt-2">
                {STANDARD_SIZES.map((s) => (
                  <button key={s.label} onClick={() => applyPreset(s)} className={`py-1 px-2 rounded border text-xs font-mono transition-colors ${darkMode ? 'border-stone-700 hover:bg-stone-800 text-white' : 'border-stone-200 hover:bg-stone-100 text-stone-800'}`}>{s.label}</button>
                ))}
              </div>
            )}
          </div>

          {/* Saw Control */}
          <div>
            <label className="text-xs font-bold uppercase tracking-wider text-stone-500 mb-2 flex items-center gap-2"><Scissors className="w-3 h-3" /> Saw Control</label>
            <div className={`p-4 rounded-xl border-2 transition-all flex flex-col gap-4 ${sawActive ? 'border-orange-500 bg-orange-900/20' : (darkMode ? 'border-stone-700 bg-stone-800' : 'border-stone-100 bg-stone-50')}`}>
              <div className="flex justify-between items-center">
                <span className="font-bold flex items-center gap-2"><Navigation className={`w-4 h-4 ${sawActive ? 'animate-pulse' : ''}`} /> Power Saw</span>
                <button onClick={() => { setSawActive(!sawActive); setSelectedId(null); setDraggingId(null); }} className={`text-xs font-bold px-3 py-1 rounded-full border ${sawActive ? 'bg-orange-600 text-white' : (darkMode ? 'bg-stone-700 text-white' : 'bg-white text-stone-500')}`}>{sawActive ? 'STOP' : 'START'}</button>
              </div>
              {sawActive && (
                <div className="space-y-2">
                  <div className="flex justify-between text-xs font-bold"><span className="flex items-center gap-1"><RotateCw className="w-3 h-3" /> Blade Angle</span><span className="font-mono">{(sawRotation * 180 / Math.PI).toFixed(0)}°</span></div>
                  <input aria-label="Blade angle" type="range" min="-1.57" max="1.57" step="0.1" value={sawRotation} onChange={(e) => setSawRotation(parseFloat(e.target.value))} className={sliderClass} />
                </div>
              )}
            </div>
          </div>

          {/* Cut List & CSV */}
          <div className={`rounded-xl border overflow-hidden flex flex-col ${panel}`}>
            <div className={`flex justify-between items-center p-3 border-b ${panel}`}>
              <div className="flex items-center gap-2"><Table2 className="w-4 h-4 text-stone-500" /><span className="text-xs font-bold uppercase tracking-wider">Cut List ({planks.length})</span></div>
              <button onClick={downloadCSV} className="text-[10px] font-bold bg-green-600 text-white px-3 py-1.5 rounded hover:bg-green-700 flex items-center gap-1 shadow-md transition-all active:scale-95"><Download className="w-3 h-3" /> Export CSV</button>
            </div>
            <div className="max-h-48 overflow-y-auto p-2 space-y-1">
              {planks.map((p, i) => (
                <button key={p.id} onClick={() => setSelectedId(p.id)} className={`w-full grid grid-cols-[auto_1fr_auto] gap-2 p-2 rounded text-xs text-left items-center border transition-all ${selectedId === p.id ? 'bg-orange-600 text-white border-orange-600' : (darkMode ? 'bg-stone-900 border-stone-700 hover:border-stone-500' : 'bg-white border-stone-200 hover:border-orange-300')}`}>
                  <span className="font-bold flex items-center gap-1">{selectedId === p.id && <MousePointer2 className="w-3 h-3" />} #{i + 1}</span>
                  <span className="opacity-80 truncate">{pieceLabel(p)} · {describePiece(p)}</span>
                  <span className="font-mono">{plankBoardFeet(p).toFixed(2)} bf</span>
                </button>
              ))}
            </div>
          </div>

          {/* Piece details (for troubleshooting cuts) */}
          <div className={`rounded-xl border ${panel}`}>
            <button onClick={() => setDebugOpen((prev) => !prev)} aria-expanded={debugOpen} className="w-full p-3 text-left text-xs font-bold uppercase tracking-wider text-stone-500">
              Piece details {debugOpen ? '−' : '+'}
            </button>
            {debugOpen && (
              <div className="px-3 pb-3 space-y-1 text-xs font-mono">
                {activePlank ? (
                  <>
                    <div>Outline points: {activePlank.points.length}</div>
                    <div>Top area: {(polygonArea(activePlank.points) * IN_PER_UNIT_WIDTH * FT_PER_UNIT_LENGTH * 12).toFixed(1)} sq in</div>
                    <div>Size: {describePiece(activePlank)}</div>
                    <div>Board feet: {plankBoardFeet(activePlank).toFixed(3)}</div>
                  </>
                ) : (
                  <div>No active piece</div>
                )}
                <div className="pt-2 border-t border-stone-300/40 dark:border-stone-600/50">
                  Last cut: {lastCutSummary.cutCount} cut, {lastCutSummary.invalidSlices} too small, {lastCutSummary.cooldownSkips} skipped
                </div>
              </div>
            )}
          </div>

          <button onClick={resetAll} className={`w-full py-3 rounded-xl border-2 font-bold flex items-center justify-center gap-2 transition-all ${darkMode ? 'border-stone-700 text-stone-400 hover:bg-stone-800' : 'border-stone-200 text-stone-600 hover:bg-stone-100'}`}><RefreshCw className="w-4 h-4" /> Reset All</button>
        </div>

        {/* Footer: live price and actions */}
        <div className={`p-6 border-t flex-shrink-0 ${darkMode ? 'border-stone-700 bg-stone-900' : 'border-stone-100 bg-white'}`}>
          <div className="flex justify-between items-end gap-4 mb-1">
            <span className="text-stone-500 text-sm">Price ({species.name})</span>
            <span className={`text-4xl font-serif ${priced.status === 'loading' ? 'opacity-60' : ''}`} aria-live="polite">{quotedLineLabel(priced, pricedLine, formatMoney)}</span>
          </div>
          <p className="text-xs text-stone-500 mb-4 text-right">
            {totalBoardFeet.toFixed(2)} board ft{pricedLine?.rate_per_board_foot ? ` × ${formatMoney(pricedLine.rate_per_board_foot)}` : ''}. Tax and shipping at checkout.
          </p>
          {priced.status === 'error' && <p className="text-xs text-red-600 mb-4 text-right" role="alert">{priced.error}</p>}
          <div className="grid grid-cols-[auto_1fr] gap-2">
            <button onClick={copyShareLink} className={`px-4 py-4 rounded-xl font-bold border-2 flex items-center gap-2 transition ${darkMode ? 'border-stone-700 hover:bg-stone-800' : 'border-stone-200 hover:bg-stone-100'}`} aria-label="Copy a link to this design">
              {shareState.status === 'copied' ? <Check className="w-4 h-4 text-green-600" /> : <Link2 className="w-4 h-4" />}
              <span className="text-sm">{shareState.status === 'copied' ? 'Copied' : 'Share'}</span>
            </button>
            <button onClick={addToCart} className={`py-4 rounded-xl font-bold flex items-center justify-center gap-2 transition transform active:scale-95 shadow-lg ${darkMode ? 'bg-white text-black hover:bg-stone-200' : 'bg-stone-900 text-white hover:bg-black'}`}>
              <ShoppingBag className="w-4 h-4" /> Add to cart
            </button>
          </div>
          {shareState.status === 'manual' && (
            <div className="mt-3 space-y-1">
              <p className="text-xs text-stone-500">Copy this link to share the design:</p>
              <input readOnly value={shareState.url} onFocus={(e) => e.target.select()} className="w-full text-xs font-mono rounded-lg border border-stone-300 dark:border-stone-700 bg-transparent px-2 py-1.5" />
            </div>
          )}
          {addedLineId && (
            <p className="mt-3 text-sm text-green-700 dark:text-green-400" role="status">
              Added to your cart. <Link href="/cart" className="underline underline-offset-2 font-semibold">View cart</Link>
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
