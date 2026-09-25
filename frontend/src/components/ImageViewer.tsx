import { useState } from "react";
import LabelLegend from "./LabelLegend";
import SafeSvg from "./SafeSvg";

interface Props {
  title?: string;
  imageUrl?: string;
  svg?: string;
  labels?: string[];
  onClose: () => void;
}

export default function ImageViewer({ title = "Illustration", imageUrl, svg, labels, onClose }: Props) {
  const [scale, setScale] = useState(1);
  const [rotation, setRotation] = useState(0);

  const zoomIn = () => setScale((s) => Math.min(s + 0.25, 4));
  const zoomOut = () => setScale((s) => Math.max(s - 0.25, 0.4));
  const rotateLeft = () => setRotation((r) => r - 90);
  const rotateRight = () => setRotation((r) => r + 90);
  const reset = () => { setScale(1); setRotation(0); };

  return (
    <div className="absolute inset-0 z-50 bg-black/90 flex flex-col">
      {/* Header */}
      <div className="flex items-center justify-between px-5 pt-10 pb-3 flex-shrink-0">
        <h2 className="text-white font-semibold text-sm">{title}</h2>
        <button
          onClick={onClose}
          className="w-8 h-8 bg-white/15 rounded-full flex items-center justify-center text-white hover:bg-white/25 transition-colors"
        >
          <CloseIcon />
        </button>
      </div>

      {/* Image area */}
      <div className="flex-1 flex items-center justify-center overflow-hidden relative">
        <div
          style={{
            transform: `scale(${scale}) rotate(${rotation}deg)`,
            transition: "transform 0.25s ease",
            transformOrigin: "center center",
          }}
          className="max-w-full max-h-full"
        >
          {svg ? (
            <div className="w-[min(90vw,60vh)] bg-white rounded-xl overflow-hidden">
              <SafeSvg svg={svg} />
            </div>
          ) : imageUrl ? (
            <img
              src={imageUrl}
              alt={title}
              className="max-w-full max-h-full object-contain rounded-xl"
              style={{ maxHeight: "60vh", maxWidth: "90vw" }}
            />
          ) : (
            <PlaceholderIllustration />
          )}
        </div>
      </div>

      {/* Scale indicator */}
      <div className="flex justify-center py-2">
        <span className="text-white/50 text-xs font-medium tabular-nums">
          {Math.round(scale * 100)}%
          {rotation !== 0 && `  ·  ${((rotation % 360) + 360) % 360}°`}
        </span>
      </div>

      {/* Legend */}
      {labels && labels.length > 0 && (
        <div className="px-6 flex-shrink-0 overflow-hidden">
          <div className="bg-white rounded-2xl p-4 max-h-40 overflow-y-auto">
            <LabelLegend labels={labels} />
          </div>
        </div>
      )}

      {/* Controls */}
      <div className="px-6 pb-12 flex-shrink-0">
        <div className="bg-white/10 rounded-2xl p-3 flex items-center justify-between gap-2">
          <ControlBtn onClick={rotateLeft} label="Rotate left">
            <RotateLeftIcon />
          </ControlBtn>
          <ControlBtn onClick={rotateRight} label="Rotate right">
            <RotateRightIcon />
          </ControlBtn>
          <ControlBtn onClick={zoomOut} label="Zoom out" disabled={scale <= 0.4}>
            <ZoomOutIcon />
          </ControlBtn>
          <ControlBtn onClick={reset} label="Reset">
            <ResetIcon />
          </ControlBtn>
          <ControlBtn onClick={zoomIn} label="Zoom in" disabled={scale >= 4}>
            <ZoomInIcon />
          </ControlBtn>
        </div>
      </div>
    </div>
  );
}

function ControlBtn({
  onClick,
  label,
  disabled,
  children,
}: {
  onClick: () => void;
  label: string;
  disabled?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      className={`flex-1 h-12 rounded-xl flex items-center justify-center text-white transition-colors ${
        disabled ? "opacity-25 cursor-default" : "hover:bg-white/20 active:bg-white/30"
      }`}
    >
      {children}
    </button>
  );
}

function PlaceholderIllustration() {
  return (
    <div
      className="rounded-2xl overflow-hidden flex flex-col items-center justify-center"
      style={{ width: 300, height: 260, background: "linear-gradient(135deg, #bbf7d0 0%, #86efac 30%, #4ade80 55%, #22c55e 80%, #16a34a 100%)" }}
    >
      {/* Simple photosynthesis diagram */}
      <svg width="260" height="220" viewBox="0 0 260 220">
        {/* Sun */}
        <circle cx="55" cy="45" r="24" fill="#fef08a" stroke="#facc15" strokeWidth="2" />
        <line x1="55" y1="13" x2="55" y2="5" stroke="#facc15" strokeWidth="2" strokeLinecap="round" />
        <line x1="55" y1="85" x2="55" y2="77" stroke="#facc15" strokeWidth="2" strokeLinecap="round" />
        <line x1="23" y1="45" x2="15" y2="45" stroke="#facc15" strokeWidth="2" strokeLinecap="round" />
        <line x1="87" y1="45" x2="95" y2="45" stroke="#facc15" strokeWidth="2" strokeLinecap="round" />
        <line x1="32" y1="22" x2="26" y2="16" stroke="#facc15" strokeWidth="2" strokeLinecap="round" />
        <line x1="78" y1="68" x2="84" y2="74" stroke="#facc15" strokeWidth="2" strokeLinecap="round" />
        <line x1="78" y1="22" x2="84" y2="16" stroke="#facc15" strokeWidth="2" strokeLinecap="round" />
        <text x="55" y="49" textAnchor="middle" fill="#92400e" fontSize="12" fontWeight="bold">☀</text>

        {/* Leaf */}
        <ellipse cx="145" cy="100" rx="70" ry="45" fill="#16a34a" transform="rotate(-15, 145, 100)" />
        <ellipse cx="145" cy="100" rx="70" ry="45" fill="#22c55e" transform="rotate(-15, 145, 100)" opacity="0.7" />
        {/* Leaf veins */}
        <line x1="85" y1="110" x2="205" y2="90" stroke="#15803d" strokeWidth="2" strokeLinecap="round" />
        <line x1="115" y1="75" x2="120" y2="115" stroke="#15803d" strokeWidth="1.5" strokeLinecap="round" />
        <line x1="145" y1="65" x2="148" y2="110" stroke="#15803d" strokeWidth="1.5" strokeLinecap="round" />
        <line x1="175" y1="72" x2="175" y2="107" stroke="#15803d" strokeWidth="1.5" strokeLinecap="round" />

        {/* Arrow: sunlight to leaf */}
        <path d="M78 60 Q105 70 118 88" fill="none" stroke="#facc15" strokeWidth="1.5" strokeDasharray="4,3" markerEnd="url(#arrow-yellow)" />
        <defs>
          <marker id="arrow-yellow" markerWidth="6" markerHeight="6" refX="3" refY="3" orient="auto">
            <path d="M0,0 L0,6 L6,3 z" fill="#facc15" />
          </marker>
          <marker id="arrow-blue" markerWidth="6" markerHeight="6" refX="3" refY="3" orient="auto">
            <path d="M0,0 L0,6 L6,3 z" fill="#93c5fd" />
          </marker>
          <marker id="arrow-green" markerWidth="6" markerHeight="6" refX="3" refY="3" orient="auto">
            <path d="M0,0 L0,6 L6,3 z" fill="#a7f3d0" />
          </marker>
        </defs>

        {/* CO2 molecules */}
        <text x="22" y="135" fill="#bfdbfe" fontSize="10" fontWeight="bold">CO₂</text>
        <path d="M48 130 Q75 115 95 108" fill="none" stroke="#93c5fd" strokeWidth="1.5" strokeDasharray="4,3" markerEnd="url(#arrow-blue)" />

        {/* Water drops */}
        <text x="20" y="170" fill="#bfdbfe" fontSize="10" fontWeight="bold">H₂O</text>
        <path d="M48 168 Q80 150 100 120" fill="none" stroke="#93c5fd" strokeWidth="1.5" strokeDasharray="4,3" markerEnd="url(#arrow-blue)" />

        {/* Output: Oxygen */}
        <text x="198" y="60" fill="#d1fae5" fontSize="10" fontWeight="bold">O₂</text>
        <path d="M198 68 Q210 75 218 85" fill="none" stroke="#a7f3d0" strokeWidth="1.5" strokeDasharray="4,3" />

        {/* Output: Glucose */}
        <text x="170" y="165" fill="#d1fae5" fontSize="10" fontWeight="bold">Glucose</text>
        <path d="M183 148 Q178 140 175 125" fill="none" stroke="#a7f3d0" strokeWidth="1.5" strokeDasharray="4,3" markerEnd="url(#arrow-green)" />

        {/* Chloroplast label */}
        <text x="130" y="103" textAnchor="middle" fill="white" fontSize="9" fontWeight="bold">Chloroplast</text>
      </svg>
    </div>
  );
}

/* Icons */
function CloseIcon() {
  return <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></svg>;
}
function RotateLeftIcon() {
  return <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="1 4 1 10 7 10" /><path d="M3.51 15a9 9 0 1 0 .49-4.95" /></svg>;
}
function RotateRightIcon() {
  return <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="23 4 23 10 17 10" /><path d="M20.49 15a9 9 0 1 1-.49-4.95" /></svg>;
}
function ZoomInIcon() {
  return <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="11" cy="11" r="8" /><line x1="21" y1="21" x2="16.65" y2="16.65" /><line x1="11" y1="8" x2="11" y2="14" /><line x1="8" y1="11" x2="14" y2="11" /></svg>;
}
function ZoomOutIcon() {
  return <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="11" cy="11" r="8" /><line x1="21" y1="21" x2="16.65" y2="16.65" /><line x1="8" y1="11" x2="14" y2="11" /></svg>;
}
function ResetIcon() {
  return <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M2.5 2v6h6M2.66 15.57a10 10 0 1 0 .57-8.38" /></svg>;
}
