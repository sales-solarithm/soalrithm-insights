'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { Star, Shield, User, ChevronDown, CheckCircle2, Sparkles } from 'lucide-react';
import {
  DesignerProfile,
  CANONICAL_DESIGNERS,
  fetchEligibleDesigners,
  findDesignerByMatch
} from '../lib/designerService';

export interface DesignerSelectProps {
  value?: string;
  onChange: (value: string, designer?: DesignerProfile) => void;
  /**
   * If true, adds an "All Designers" option at the top with an empty string value.
   * Useful in table and directory search/filter toolbars.
   */
  filterMode?: boolean;
  filterAllLabel?: string;
  /**
   * If true, renders a clean identification chip under the select showing partner/engineer details.
   */
  showBadges?: boolean;
  disabled?: boolean;
  className?: string;
  selectClassName?: string;
  designers?: DesignerProfile[];
  placeholder?: string;
  id?: string;
  label?: string;
  required?: boolean;
}

export default function DesignerSelect({
  value = '',
  onChange,
  filterMode = false,
  filterAllLabel = 'All Designers',
  showBadges = false,
  disabled = false,
  className = '',
  selectClassName = '',
  designers: customDesigners,
  placeholder = 'Select Design Engineer...',
  id,
  label,
  required = false
}: DesignerSelectProps) {
  const [loadedDesigners, setLoadedDesigners] = useState<DesignerProfile[]>(
    customDesigners && customDesigners.length > 0 ? customDesigners : Array.from(CANONICAL_DESIGNERS)
  );
  const [loading, setLoading] = useState<boolean>(!customDesigners || customDesigners.length === 0);

  // Sync or fetch dynamic staff if not provided via props
  useEffect(() => {
    if (customDesigners && customDesigners.length > 0) {
      setLoadedDesigners(customDesigners);
      setLoading(false);
      return;
    }

    let isMounted = true;
    fetchEligibleDesigners()
      .then((profiles) => {
        if (isMounted && profiles.length > 0) {
          setLoadedDesigners(profiles);
        }
      })
      .catch((err) => {
        console.warn('Failed to load dynamic designers, adhering to canonical baseline:', err);
      })
      .finally(() => {
        if (isMounted) setLoading(false);
      });

    return () => {
      isMounted = false;
    };
  }, [customDesigners]);

  // Group designers into Partners and Dedicated Engineers
  const { partners, staff } = useMemo(() => {
    const p: DesignerProfile[] = [];
    const s: DesignerProfile[] = [];
    loadedDesigners.forEach((d) => {
      if (d.isPartner) {
        p.push(d);
      } else {
        s.push(d);
      }
    });
    return { partners: p, staff: s };
  }, [loadedDesigners]);

  // Resolve currently selected designer
  const selectedDesigner = useMemo(() => {
    if (!value) return undefined;
    return findDesignerByMatch(value, loadedDesigners);
  }, [value, loadedDesigners]);

  const handleChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const val = e.target.value;
    const match = findDesignerByMatch(val, loadedDesigners);
    onChange(val, match);
  };

  return (
    <div className={`space-y-1.5 ${className}`}>
      {label && (
        <label htmlFor={id} className="block text-xs font-semibold text-gray-300">
          {label} {required && <span className="text-[#D4AF37]">*</span>}
        </label>
      )}

      <div className="relative">
        <select
          id={id}
          value={value}
          onChange={handleChange}
          disabled={disabled || loading}
          required={required}
          className={`w-full appearance-none bg-[#1A1A1A] border border-[#333333] text-gray-200 text-xs rounded-lg px-3 py-2 pr-8 focus:outline-none focus:border-[#D4AF37] focus:ring-1 focus:ring-[#D4AF37]/30 transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${selectClassName}`}
        >
          {filterMode ? (
            <option value="" className="bg-[#1A1A1A] text-gray-300">
              {filterAllLabel}
            </option>
          ) : (
            <option value="" disabled className="bg-[#1A1A1A] text-gray-500">
              {placeholder}
            </option>
          )}

          {/* Group 1: Company Partners (Executive & Technical Leads) */}
          {partners.length > 0 && (
            <optgroup
              label="★ Company Partners (Executive & Technical Leads)"
              className="bg-[#181818] font-bold text-[#D4AF37]"
            >
              {partners.map((partner) => (
                <option
                  key={partner.id || partner.email}
                  value={partner.email}
                  className="bg-[#1F1F1F] text-gray-100 font-normal py-1"
                >
                  ★ {partner.formattedLabel}
                </option>
              ))}
            </optgroup>
          )}

          {/* Group 2: Dedicated Solar PV Design Engineers */}
          {staff.length > 0 && (
            <optgroup
              label="⚡ Solar PV Design Engineers"
              className="bg-[#181818] font-bold text-gray-400"
            >
              {staff.map((eng) => (
                <option
                  key={eng.id || eng.email}
                  value={eng.email}
                  className="bg-[#1F1F1F] text-gray-200 font-normal py-1"
                >
                  {eng.formattedLabel}
                </option>
              ))}
            </optgroup>
          )}
        </select>

        {/* Dropdown caret */}
        <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center px-2.5 text-gray-400">
          <ChevronDown className="w-3.5 h-3.5" />
        </div>
      </div>

      {/* Selected Designer Badge / Meta Pill */}
      {showBadges && selectedDesigner && (
        <div
          className={`flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg border text-[11px] transition-all ${
            selectedDesigner.isPartner
              ? 'bg-[#D4AF37]/10 border-[#D4AF37]/30 text-amber-200'
              : 'bg-[#222222] border-[#333333] text-gray-300'
          }`}
        >
          <div className="flex items-center space-x-2 truncate">
            {selectedDesigner.isPartner ? (
              <Star className="w-3.5 h-3.5 text-[#D4AF37] fill-[#D4AF37] shrink-0" />
            ) : (
              <Shield className="w-3.5 h-3.5 text-blue-400 shrink-0" />
            )}
            <span className="font-semibold text-white truncate">{selectedDesigner.name}</span>
            <span className="text-[10px] text-gray-400 truncate">({selectedDesigner.role})</span>
          </div>
          <span className="text-[10px] font-mono text-gray-400 shrink-0">
            {selectedDesigner.employeeId}
          </span>
        </div>
      )}
    </div>
  );
}
