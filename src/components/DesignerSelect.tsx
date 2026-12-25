'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { Star, Shield } from 'lucide-react';
import {
  DesignerProfile,
  fetchEligibleDesigners,
  findDesignerByMatch
} from '../lib/designerService';
import SearchableSelect, { SearchableSelectOption } from './SearchableSelect';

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
    customDesigners && customDesigners.length > 0 ? customDesigners : []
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

  // Build grouped SearchableSelect options
  const searchOptions = useMemo<SearchableSelectOption[]>(() => {
    const list: SearchableSelectOption[] = [];
    partners.forEach((partner) => {
      list.push({
        value: partner.email,
        label: `★ ${partner.formattedLabel}`,
        subLabel: `${partner.role} · ${partner.email}`,
        badge: 'Partner',
        group: '★ Company Partners (Executive & Technical Leads)'
      });
    });
    staff.forEach((eng) => {
      list.push({
        value: eng.email,
        label: eng.formattedLabel,
        subLabel: `${eng.role} · ${eng.email}`,
        badge: eng.employeeId || 'Engineer',
        group: '⚡ Solar PV Design Engineers'
      });
    });
    return list;
  }, [partners, staff]);

  // Resolve currently selected designer
  const selectedDesigner = useMemo(() => {
    if (!value) return undefined;
    return findDesignerByMatch(value, loadedDesigners);
  }, [value, loadedDesigners]);

  const handleSelectChange = (val: string) => {
    if (!val) {
      onChange('', undefined);
      return;
    }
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

      <SearchableSelect
        id={id}
        options={searchOptions}
        value={selectedDesigner?.email || value}
        onChange={handleSelectChange}
        placeholder={placeholder}
        searchPlaceholder="Search designer or partner..."
        allOptionLabel={filterMode ? filterAllLabel : undefined}
        clearable={!required && !filterMode}
        disabled={disabled || loading}
        triggerClassName={`!bg-[#1A1A1A] !border-[#333333] text-gray-200 ${selectClassName}`}
      />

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
