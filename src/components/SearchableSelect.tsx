'use client';

import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, Search, X, Check } from 'lucide-react';

export interface SearchableSelectOption {
  value: string;
  label: string;
  subLabel?: string;
  badge?: string;
  group?: string;
}

export interface SearchableSelectProps {
  options: SearchableSelectOption[];
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  searchPlaceholder?: string;
  disabled?: boolean;
  clearable?: boolean;
  allOptionLabel?: string;
  className?: string;
  triggerClassName?: string;
  compact?: boolean;
  showSelectedBadge?: boolean;
  emptyText?: string;
  id?: string;
}

interface DropdownCoords {
  left: number;
  width: number;
  top?: number;
  bottom?: number;
  listMaxHeight: number;
  openUpward: boolean;
}

export default function SearchableSelect({
  options,
  value,
  onChange,
  placeholder = 'Select option...',
  searchPlaceholder = 'Type to search...',
  disabled = false,
  clearable = false,
  allOptionLabel,
  className = 'w-full',
  triggerClassName = '',
  compact = false,
  showSelectedBadge = true,
  emptyText = 'No matching options found',
  id
}: SearchableSelectProps) {
  const [isMounted, setIsMounted] = useState(false);
  const [isOpen, setIsOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [highlightedIndex, setHighlightedIndex] = useState(0);
  const [coords, setCoords] = useState<DropdownCoords>({
    left: 0,
    width: 240,
    top: 0,
    listMaxHeight: 240,
    openUpward: false
  });

  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const optionRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const pointerDownRef = useRef(false);
  const suppressFocusOpenRef = useRef(false);

  useEffect(() => {
    setIsMounted(true);
  }, []);

  const updatePosition = useCallback(() => {
    if (!triggerRef.current || typeof window === 'undefined') return;
    const rect = triggerRef.current.getBoundingClientRect();
    const spaceBelow = window.innerHeight - rect.bottom - 12;
    const spaceAbove = rect.top - 12;
    const openUpward = spaceBelow < 240 && spaceAbove > spaceBelow;
    const availableSpace = openUpward ? spaceAbove : spaceBelow;
    const listMaxHeight = Math.min(280, Math.max(130, availableSpace - 56));
    const minWidth = Math.max(rect.width, 200);
    const maxLeft = Math.max(8, window.innerWidth - minWidth - 8);
    const left = Math.min(Math.max(8, rect.left), maxLeft);

    if (openUpward) {
      setCoords({
        left,
        width: minWidth,
        bottom: window.innerHeight - rect.top + 6,
        listMaxHeight,
        openUpward: true
      });
    } else {
      setCoords({
        left,
        width: minWidth,
        top: rect.bottom + 6,
        listMaxHeight,
        openUpward: false
      });
    }
  }, []);

  const closeDropdown = useCallback((returnFocusToTrigger = false) => {
    suppressFocusOpenRef.current = true;
    setIsOpen(false);
    setSearchQuery('');
    if (returnFocusToTrigger) {
      requestAnimationFrame(() => {
        triggerRef.current?.focus();
      });
    }
    setTimeout(() => {
      suppressFocusOpenRef.current = false;
    }, 150);
  }, []);

  const openDropdown = useCallback(() => {
    if (disabled) return;
    setSearchQuery('');
    updatePosition();
    setIsOpen(true);
  }, [disabled, updatePosition]);

  // Focus search input and set initial highlight when opening
  useEffect(() => {
    if (!isOpen) return;
    updatePosition();
    const timer = requestAnimationFrame(() => {
      searchInputRef.current?.focus();
    });
    return () => cancelAnimationFrame(timer);
  }, [isOpen, updatePosition]);

  // Keep dropdown aligned on modal/window scroll or resize
  useEffect(() => {
    if (!isOpen) return;
    const handleReposition = () => updatePosition();
    window.addEventListener('resize', handleReposition);
    window.addEventListener('scroll', handleReposition, true);
    return () => {
      window.removeEventListener('resize', handleReposition);
      window.removeEventListener('scroll', handleReposition, true);
    };
  }, [isOpen, updatePosition]);

  // Close when clicking outside both trigger container and portaled dropdown
  useEffect(() => {
    if (!isOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        containerRef.current?.contains(target) ||
        dropdownRef.current?.contains(target)
      ) {
        return;
      }
      closeDropdown(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [isOpen, closeDropdown]);

  const safeOptions = useMemo(() => {
    if (!Array.isArray(options)) return [];
    return options
      .filter((opt) => opt !== null && opt !== undefined && typeof opt === 'object')
      .map((opt) => ({
        ...opt,
        value: String(opt?.value ?? ''),
        label: String(opt?.label ?? opt?.value ?? ''),
        subLabel: opt?.subLabel !== undefined && opt?.subLabel !== null ? String(opt.subLabel) : undefined,
        badge: opt?.badge !== undefined && opt?.badge !== null ? String(opt.badge) : undefined,
        group: opt?.group !== undefined && opt?.group !== null ? String(opt.group) : undefined
      }));
  }, [options]);

  // Selected option metadata for trigger display
  const selectedOption = useMemo(() => {
    if (value === '' || value === undefined || value === null) return null;
    const strVal = String(value);
    const direct = safeOptions.find((o) => o.value === strVal);
    if (direct) return direct;
    const lowerVal = strVal.toLowerCase().trim();
    return safeOptions.find((o) => String(o?.value ?? '').toLowerCase().trim() === lowerVal) || null;
  }, [safeOptions, value]);

  // Build visible flat options list (always starts with all options when query is empty)
  const visibleItems = useMemo(() => {
    const q = String(searchQuery ?? '').trim().toLowerCase();
    const result: (SearchableSelectOption & { isAllOption?: boolean })[] = [];

    if (allOptionLabel !== undefined && allOptionLabel !== null) {
      const safeAllLabel = String(allOptionLabel);
      if (!q || safeAllLabel.toLowerCase().includes(q)) {
        result.push({
          value: '',
          label: safeAllLabel,
          isAllOption: true
        });
      }
    }

    const filtered = !q
      ? safeOptions
      : safeOptions.filter((opt) => {
          const label = String(opt?.label ?? '').toLowerCase();
          const val = String(opt?.value ?? '').toLowerCase();
          const subLabel = String(opt?.subLabel ?? '').toLowerCase();
          const badge = String(opt?.badge ?? '').toLowerCase();
          const group = String(opt?.group ?? '').toLowerCase();
          return (
            label.includes(q) ||
            val.includes(q) ||
            subLabel.includes(q) ||
            badge.includes(q) ||
            group.includes(q)
          );
        });

    // Preserve first-appearance group ordering so grouped headers never fragment
    const hasGroups = filtered.some((o) => Boolean(o.group));
    if (hasGroups) {
      const groupedMap = new Map<string, SearchableSelectOption[]>();
      const ungroupedKey = '__ungrouped__';
      filtered.forEach((opt) => {
        const key = opt.group || ungroupedKey;
        if (!groupedMap.has(key)) groupedMap.set(key, []);
        groupedMap.get(key)!.push(opt);
      });
      groupedMap.forEach((items) => {
        items.forEach((item) => result.push(item));
      });
    } else {
      filtered.forEach((item) => result.push(item));
    }

    return result;
  }, [safeOptions, searchQuery, allOptionLabel]);

  // Reset/clamp highlighted index when filtered list updates
  useEffect(() => {
    if (!isOpen) return;
    const lowerVal = String(value ?? '').toLowerCase().trim();
    const selectedIdx = visibleItems.findIndex(
      (item) =>
        item.value === value ||
        (!item.isAllOption && String(item?.value ?? '').toLowerCase().trim() === lowerVal)
    );
    setHighlightedIndex(selectedIdx >= 0 ? selectedIdx : 0);
  }, [visibleItems, value, isOpen]);

  // Keep highlighted item scrolled into view during keyboard navigation
  useEffect(() => {
    if (!isOpen) return;
    const el = optionRefs.current[highlightedIndex];
    if (el) {
      el.scrollIntoView({ block: 'nearest' });
    }
  }, [highlightedIndex, isOpen]);

  const handleSelectOption = (optValue: string) => {
    onChange(optValue);
    closeDropdown(true);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (!isOpen) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        openDropdown();
      }
      return;
    }

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (visibleItems.length > 0) {
        setHighlightedIndex((prev) => (prev + 1) % visibleItems.length);
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (visibleItems.length > 0) {
        setHighlightedIndex((prev) => (prev - 1 + visibleItems.length) % visibleItems.length);
      }
    } else if (e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      const target = visibleItems[highlightedIndex];
      if (target) {
        handleSelectOption(target.value);
      }
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      closeDropdown(true);
    } else if (e.key === 'Tab') {
      closeDropdown(false);
    }
  };

  const displayLabel = selectedOption
    ? selectedOption.label
    : value
      ? value
      : allOptionLabel || placeholder;

  const hasSelectedValue = Boolean(selectedOption || (value !== '' && value !== undefined && value !== null));

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        onMouseDown={() => {
          pointerDownRef.current = true;
        }}
        onFocus={() => {
          if (pointerDownRef.current) {
            pointerDownRef.current = false;
            return;
          }
          if (!suppressFocusOpenRef.current && !isOpen && !disabled) {
            openDropdown();
          }
        }}
        onClick={() => {
          pointerDownRef.current = false;
          if (disabled) return;
          if (isOpen) {
            closeDropdown(false);
          } else {
            openDropdown();
          }
        }}
        onKeyDown={handleKeyDown}
        className={`w-full flex items-center justify-between gap-2 text-left text-xs ${
          compact ? 'py-1 px-2.5 min-h-[30px]' : 'py-2 px-3 min-h-[38px]'
        } bg-white dark:bg-[#1E1E1E] border rounded-xl transition-all cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed ${
          isOpen
            ? 'border-[#D4AF37] ring-1 ring-[#D4AF37]/40'
            : 'border-gray-300 dark:border-neutral-700 hover:border-[#D4AF37]/60'
        } ${triggerClassName}`}
      >
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <span
            className={`truncate ${
              hasSelectedValue
                ? 'font-semibold text-gray-900 dark:text-gray-100'
                : 'text-gray-500 dark:text-gray-400'
            }`}
          >
            {displayLabel}
          </span>
          {showSelectedBadge && selectedOption?.badge && (
            <span className="shrink-0 px-1.5 py-0.5 rounded text-[10px] font-bold bg-[#D4AF37]/15 text-[#D4AF37] border border-[#D4AF37]/30">
              {selectedOption.badge}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {clearable && hasSelectedValue && !disabled && (
            <span
              role="button"
              tabIndex={-1}
              aria-label="Clear selection"
              onMouseDown={(e) => {
                e.preventDefault();
                e.stopPropagation();
              }}
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                onChange('');
              }}
              className="p-0.5 rounded text-gray-400 hover:text-rose-500 dark:hover:text-rose-400 hover:bg-gray-100 dark:hover:bg-neutral-800 transition-colors"
            >
              <X className="w-3.5 h-3.5" />
            </span>
          )}
          <ChevronDown
            className={`w-3.5 h-3.5 text-gray-400 transition-transform duration-150 ${
              isOpen ? 'rotate-180 text-[#D4AF37]' : ''
            }`}
          />
        </div>
      </button>

      {isMounted &&
        isOpen &&
        createPortal(
          <div
            ref={dropdownRef}
            role="listbox"
            style={{
              position: 'fixed',
              left: `${coords.left}px`,
              width: `${coords.width}px`,
              ...(coords.openUpward
                ? { bottom: `${coords.bottom}px` }
                : { top: `${coords.top}px` }),
              zIndex: 9999
            }}
            className="rounded-xl bg-white dark:bg-[#1A1A1A] border border-gray-200 dark:border-neutral-700 shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Search Input Header */}
            <div className="p-2 border-b border-gray-100 dark:border-neutral-800 bg-gray-50/80 dark:bg-[#141414]">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-gray-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  onKeyDown={handleKeyDown}
                  placeholder={searchPlaceholder}
                  className="w-full text-xs py-1.5 pl-8 pr-7 bg-white dark:bg-[#202020] border border-gray-200 dark:border-neutral-700 rounded-lg focus:outline-none focus:border-[#D4AF37] text-gray-900 dark:text-gray-100 placeholder-gray-400"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('');
                      searchInputRef.current?.focus();
                    }}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>
            </div>

            {/* Scrollable Options List */}
            <div
              style={{ maxHeight: `${coords.listMaxHeight}px` }}
              className="overflow-y-auto p-1.5 space-y-0.5"
            >
              {visibleItems.length === 0 ? (
                <div className="py-5 px-3 text-center text-xs text-gray-500 dark:text-gray-400">
                  {emptyText}
                </div>
              ) : (
                visibleItems.map((item, idx) => {
                  const prevItem = idx > 0 ? visibleItems[idx - 1] : null;
                  const showGroupHeader =
                    !item.isAllOption &&
                    Boolean(item.group) &&
                    item.group !== prevItem?.group;

                  const isSelected = item.isAllOption
                    ? value === '' || value === undefined || value === null
                    : item.value === value ||
                      (Boolean(value) &&
                        String(item?.value ?? '').toLowerCase().trim() === String(value).toLowerCase().trim());

                  const isHighlighted = idx === highlightedIndex;

                  return (
                    <React.Fragment key={`${item.isAllOption ? '__all__' : item.value}-${idx}`}>
                      {showGroupHeader && (
                        <div className="px-2.5 pt-2 pb-1 text-[10px] font-bold uppercase tracking-wider text-gray-500 dark:text-gray-400 select-none">
                          {item.group}
                        </div>
                      )}
                      <button
                        ref={(el) => {
                          optionRefs.current[idx] = el;
                        }}
                        type="button"
                        role="option"
                        aria-selected={isSelected}
                        onMouseEnter={() => setHighlightedIndex(idx)}
                        onClick={() => handleSelectOption(item.value)}
                        className={`w-full text-left px-2.5 py-2 rounded-lg flex items-center justify-between gap-2 text-xs transition-colors cursor-pointer ${
                          isSelected
                            ? 'bg-[#D4AF37]/15 text-gray-900 dark:text-white font-semibold'
                            : isHighlighted
                              ? 'bg-gray-100 dark:bg-[#262626] text-gray-900 dark:text-gray-100'
                              : 'text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-[#262626]'
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="truncate font-medium">
                            {item.label}
                          </div>
                          {item.subLabel && (
                            <div className="text-[11px] text-gray-500 dark:text-gray-400 truncate mt-0.5">
                              {item.subLabel}
                            </div>
                          )}
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          {item.badge && (
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-[#D4AF37]/15 text-[#D4AF37] border border-[#D4AF37]/30">
                              {item.badge}
                            </span>
                          )}
                          {isSelected && <Check className="w-3.5 h-3.5 text-[#D4AF37]" />}
                        </div>
                      </button>
                    </React.Fragment>
                  );
                })
              )}
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}
