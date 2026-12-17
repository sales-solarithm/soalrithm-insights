'use client';

import React from 'react';

interface BrandingIconProps {
  className?: string;
  size?: number | string;
  showContainer?: boolean;
  containerClassName?: string;
  ariaLabel?: string;
}

/**
 * Solarithm Universe - 3D Orange Energy / Lightning Bolt Emblem
 * An isometric, high-contrast energy bolt with bright orange-amber front face (#FF7A00 to #FF9E2C),
 * darker 3D extrusion sides (#D95D00), specular highlights, and warm radial ambient glow.
 */
export const BrandingIcon: React.FC<BrandingIconProps> = ({
  className = 'w-8 h-8',
  size,
  showContainer = true,
  containerClassName = '',
  ariaLabel = 'Solarithm Universe Emblem'
}) => {
  const iconSvg = (
    <svg
      viewBox="0 0 100 100"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className="w-full h-full drop-shadow-[0_2px_8px_rgba(255,122,0,0.45)]"
      style={size ? { width: size, height: size } : undefined}
    >
      <defs>
        {/* Front Face Radiant Orange-Amber Gradient */}
        <linearGradient id="suBoltFront" x1="25%" y1="10%" x2="75%" y2="90%">
          <stop offset="0%" stopColor="#FFA439" />
          <stop offset="30%" stopColor="#FF850A" />
          <stop offset="70%" stopColor="#FF6A00" />
          <stop offset="100%" stopColor="#E64A00" />
        </linearGradient>

        {/* 3D Extrusion Side Wall Gradient (Deep Dimension) */}
        <linearGradient id="suBoltExtrusion" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#E65A00" />
          <stop offset="40%" stopColor="#D95D00" />
          <stop offset="80%" stopColor="#B24100" />
          <stop offset="100%" stopColor="#7E2400" />
        </linearGradient>

        {/* 3D Horizontal Step Shelf Gradient */}
        <linearGradient id="suBoltShelf" x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" stopColor="#FF9326" />
          <stop offset="100%" stopColor="#E65A00" />
        </linearGradient>

        {/* 3D Underside Crease Shadow */}
        <linearGradient id="suBoltUnderside" x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stopColor="#8C2B00" />
          <stop offset="100%" stopColor="#5E1700" />
        </linearGradient>

        {/* Specular Edge Highlight Gradient */}
        <linearGradient id="suBoltHighlight" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#FFF4D9" stopOpacity="0.95" />
          <stop offset="50%" stopColor="#FFD285" stopOpacity="0.6" />
          <stop offset="100%" stopColor="#FFA02C" stopOpacity="0.1" />
        </linearGradient>

        {/* Radial Ambient Energy Glow */}
        <radialGradient id="suAmbientGlow" cx="48%" cy="50%" r="48%">
          <stop offset="0%" stopColor="#FF7A00" stopOpacity="0.35" />
          <stop offset="55%" stopColor="#FF7A00" stopOpacity="0.12" />
          <stop offset="100%" stopColor="#FF7A00" stopOpacity="0" />
        </radialGradient>

        {/* Soft Contact Drop Shadow */}
        <filter id="suContactBlur" x="-20%" y="-20%" width="140%" height="140%">
          <feGaussianBlur stdDeviation="3.5" />
        </filter>
      </defs>

      {/* 1. Ambient Warm Glow Behind Bolt */}
      <circle cx="50" cy="50" r="42" fill="url(#suAmbientGlow)" />

      {/* 2. Soft Projected Contact Shadow */}
      <ellipse
        cx="40"
        cy="92"
        rx="15"
        ry="4.5"
        fill="#7A2200"
        opacity="0.45"
        filter="url(#suContactBlur)"
      />

      {/* 3. 3D Extrusion Sides (Physical Depth & Thickness) */}
      {/* 3A. Upper Right Extrusion Facet */}
      <polygon
        points="56,12 62,17 56,47 50,42"
        fill="url(#suBoltExtrusion)"
      />

      {/* 3B. Middle Step Horizontal Shelf Extrusion */}
      <polygon
        points="50,42 56,47 74,47 68,42"
        fill="url(#suBoltShelf)"
      />

      {/* 3C. Major Lower-Right Extrusion Wall */}
      <polygon
        points="68,42 74,47 40,93 34,88"
        fill="url(#suBoltExtrusion)"
      />

      {/* 3D. Underside Crease Shadow at Inner Waist */}
      <polygon
        points="28,48 46,48 52,53 34,53"
        fill="url(#suBoltUnderside)"
      />

      {/* 4. Front Face (Primary Vibrant Orange-Amber Polygonal Bolt) */}
      <polygon
        points="56,12 28,48 46,48 34,88 68,42 50,42"
        fill="url(#suBoltFront)"
      />

      {/* 5. Chiseled Bevel / Subtle Lighting Gradient Overlay on Left Half */}
      <polygon
        points="56,12 28,48 46,48 48,46 53,28"
        fill="#FFFFFF"
        opacity="0.14"
      />

      {/* 6. Razor-Sharp Specular Edge Highlights */}
      {/* Upper-Left Leading Bevel */}
      <polyline
        points="55,13 29,48"
        stroke="url(#suBoltHighlight)"
        strokeWidth="2.5"
        strokeLinecap="round"
      />

      {/* Waist Horizontal Edge Highlight */}
      <line
        x1="29"
        y1="48"
        x2="45"
        y2="48"
        stroke="#FFF0D0"
        strokeWidth="2"
        strokeLinecap="round"
        opacity="0.9"
      />

      {/* Lower Sharp Tip Specular Bevel */}
      <line
        x1="46"
        y1="49"
        x2="35"
        y2="87"
        stroke="url(#suBoltHighlight)"
        strokeWidth="1.8"
        strokeLinecap="round"
      />

      {/* 7. Apex Light Glint */}
      <circle cx="56" cy="13" r="1.5" fill="#FFFFFF" opacity="0.9" />
    </svg>
  );

  if (!showContainer) {
    return (
      <div className={`inline-flex items-center justify-center shrink-0 ${className}`} aria-label={ariaLabel}>
        {iconSvg}
      </div>
    );
  }

  return (
    <div
      className={`relative inline-flex items-center justify-center shrink-0 rounded-xl overflow-hidden p-1.5 transition-all duration-200 
      bg-gradient-to-b from-white to-gray-50 dark:from-[#22252A] dark:to-[#17191D] 
      border border-orange-500/25 dark:border-orange-500/30 
      shadow-[0_2px_10px_rgba(255,122,0,0.18)] dark:shadow-[0_2px_14px_rgba(255,122,0,0.22)]
      hover:border-orange-500/40 hover:shadow-[0_4px_16px_rgba(255,122,0,0.32)]
      ${className} ${containerClassName}`}
      aria-label={ariaLabel}
    >
      {/* Subtle interior rim glow */}
      <div className="absolute inset-0 bg-gradient-to-tr from-orange-500/10 via-transparent to-amber-400/10 pointer-events-none rounded-xl" />
      {iconSvg}
    </div>
  );
};

export default BrandingIcon;
