'use client';

import React, { useState, useEffect } from 'react';
import { AlertTriangle, AlertCircle, CheckCircle2, X, Loader2 } from 'lucide-react';

export type ConfirmModalVariant = 'danger' | 'warning' | 'primary';

export interface ConfirmModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: () => void | Promise<void>;
  title: string;
  message: React.ReactNode;
  confirmText?: string;
  cancelText?: string;
  variant?: ConfirmModalVariant;
  /**
   * Optional string that the user must type exactly (e.g. "DELETE" or "WIPE")
   * before the confirm button becomes active.
   */
  requireConfirmationText?: string;
  confirmationInputPlaceholder?: string;
  isLoading?: boolean;
}

export default function ConfirmModal({
  isOpen,
  onClose,
  onConfirm,
  title,
  message,
  confirmText = 'Confirm',
  cancelText = 'Cancel',
  variant = 'primary',
  requireConfirmationText,
  confirmationInputPlaceholder,
  isLoading = false
}: ConfirmModalProps) {
  const [typedInput, setTypedInput] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Reset input when modal opens or closes
  useEffect(() => {
    if (isOpen) {
      setTypedInput('');
      setSubmitting(false);
    }
  }, [isOpen]);

  // Handle ESC key to close
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isLoading && !submitting) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isLoading, submitting, onClose]);

  if (!isOpen) return null;

  const isConfirmationSatisfied = requireConfirmationText
    ? typedInput.trim() === requireConfirmationText.trim()
    : true;

  const handleConfirm = async () => {
    if (!isConfirmationSatisfied || isLoading || submitting) return;
    try {
      setSubmitting(true);
      await onConfirm();
    } catch (err) {
      console.error('ConfirmModal onConfirm error:', err);
    } finally {
      setSubmitting(false);
    }
  };

  // Color styles based on variant
  const variantStyles = {
    danger: {
      border: 'border-red-500/30',
      iconBg: 'bg-red-500/10 text-red-400 border border-red-500/20',
      buttonBg: 'bg-red-600 hover:bg-red-500 text-white shadow-lg shadow-red-600/20',
      focusBorder: 'focus:border-red-500 focus:ring-red-500/30',
      icon: <AlertCircle className="w-5 h-5 text-red-400" />
    },
    warning: {
      border: 'border-amber-500/30',
      iconBg: 'bg-amber-500/10 text-amber-400 border border-amber-500/20',
      buttonBg: 'bg-amber-600 hover:bg-amber-500 text-black font-semibold shadow-lg shadow-amber-600/20',
      focusBorder: 'focus:border-amber-500 focus:ring-amber-500/30',
      icon: <AlertTriangle className="w-5 h-5 text-amber-400" />
    },
    primary: {
      border: 'border-[#D4AF37]/30',
      iconBg: 'bg-[#D4AF37]/10 text-[#D4AF37] border border-[#D4AF37]/20',
      buttonBg: 'bg-[#D4AF37] hover:bg-[#E5C158] text-black font-bold shadow-lg shadow-[#D4AF37]/20',
      focusBorder: 'focus:border-[#D4AF37] focus:ring-[#D4AF37]/30',
      icon: <CheckCircle2 className="w-5 h-5 text-[#D4AF37]" />
    }
  }[variant];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-in fade-in duration-150"
    >
      <div
        className={`relative w-full max-w-md bg-[#161616] text-gray-100 rounded-2xl border ${variantStyles.border} shadow-2xl overflow-hidden`}
      >
        {/* Modal Header */}
        <div className="flex items-start justify-between p-5 border-b border-[#262626]">
          <div className="flex items-center space-x-3">
            <div className={`p-2.5 rounded-xl ${variantStyles.iconBg}`}>
              {variantStyles.icon}
            </div>
            <div>
              <h3 id="confirm-modal-title" className="text-base font-bold text-white tracking-wide">
                {title}
              </h3>
              <p className="text-[11px] text-gray-400 mt-0.5">Please review before confirming this operation</p>
            </div>
          </div>
          <button
            onClick={onClose}
            disabled={isLoading || submitting}
            className="p-1 rounded-lg text-gray-400 hover:text-white hover:bg-[#262626] transition-colors disabled:opacity-50"
            aria-label="Close dialog"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Modal Content */}
        <div className="p-5 space-y-4">
          <div className="text-xs text-gray-300 leading-relaxed">
            {typeof message === 'string' ? <p>{message}</p> : message}
          </div>

          {/* Optional typing confirmation requirement */}
          {requireConfirmationText && (
            <div className="pt-2 space-y-2">
              <label className="block text-[11px] font-medium text-gray-400">
                Type <span className="font-mono font-bold text-white bg-[#222222] px-1.5 py-0.5 rounded border border-[#333333] select-all">{requireConfirmationText}</span> to proceed:
              </label>
              <input
                type="text"
                value={typedInput}
                onChange={(e) => setTypedInput(e.target.value)}
                placeholder={confirmationInputPlaceholder || `Type "${requireConfirmationText}"`}
                disabled={isLoading || submitting}
                className={`w-full bg-[#1F1F1F] border border-[#333333] rounded-lg px-3 py-2 text-xs text-white placeholder-gray-500 focus:outline-none focus:ring-1 ${variantStyles.focusBorder} transition-colors font-mono`}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && isConfirmationSatisfied) {
                    e.preventDefault();
                    handleConfirm();
                  }
                }}
                autoFocus
              />
            </div>
          )}
        </div>

        {/* Modal Actions */}
        <div className="flex items-center justify-end space-x-3 p-4 bg-[#121212] border-t border-[#262626]">
          <button
            type="button"
            onClick={onClose}
            disabled={isLoading || submitting}
            className="px-4 py-2 rounded-lg text-xs font-semibold text-gray-300 bg-[#222222] hover:bg-[#2C2C2C] hover:text-white border border-[#333333] transition-colors disabled:opacity-50"
          >
            {cancelText}
          </button>
          <button
            type="button"
            onClick={handleConfirm}
            disabled={!isConfirmationSatisfied || isLoading || submitting}
            className={`flex items-center space-x-2 px-4 py-2 rounded-lg text-xs font-semibold transition-all disabled:opacity-40 disabled:cursor-not-allowed ${variantStyles.buttonBg}`}
          >
            {(isLoading || submitting) && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            <span>{confirmText}</span>
          </button>
        </div>
      </div>
    </div>
  );
}

export { ConfirmModal };

export interface PromptModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSubmit: (value: string) => void | Promise<void>;
  title: string;
  description?: string;
  inputLabel?: string;
  placeholder?: string;
  defaultValue?: string;
  confirmText?: string;
  cancelText?: string;
  isLoading?: boolean;
  validate?: (value: string) => string | null;
}

/**
 * PromptModal
 * Clean text input dialog for adding inline Pricing Categories (e.g. T5),
 * Scopes (e.g. Turnkey Civil Works), and Sub-Services (e.g. Express Tier) directly in tables.
 */
export function PromptModal({
  isOpen,
  onClose,
  onSubmit,
  title,
  description,
  inputLabel = 'Name / Label',
  placeholder = 'Enter value...',
  defaultValue = '',
  confirmText = 'Add',
  cancelText = 'Cancel',
  isLoading = false,
  validate
}: PromptModalProps) {
  const [value, setValue] = useState(defaultValue);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setValue(defaultValue);
      setError(null);
      setSubmitting(false);
    }
  }, [isOpen, defaultValue]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isLoading && !submitting) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isLoading, submitting, onClose]);

  if (!isOpen) return null;

  const handleSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const trimmed = value.trim();
    if (!trimmed) {
      setError('Value cannot be empty');
      return;
    }
    if (validate) {
      const validationError = validate(trimmed);
      if (validationError) {
        setError(validationError);
        return;
      }
    }
    try {
      setSubmitting(true);
      setError(null);
      await onSubmit(trimmed);
      onClose();
    } catch (err: any) {
      setError(err?.message || 'Failed to save value');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="prompt-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-in fade-in duration-150"
    >
      <div className="relative w-full max-w-md bg-[#161616] text-gray-100 rounded-2xl border border-[#D4AF37]/30 shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-start justify-between p-5 border-b border-[#262626]">
          <div>
            <h3 id="prompt-modal-title" className="text-base font-bold text-white tracking-wide">
              {title}
            </h3>
            {description && (
              <p className="text-[11px] text-gray-400 mt-0.5">{description}</p>
            )}
          </div>
          <button
            onClick={onClose}
            disabled={isLoading || submitting}
            className="p-1 rounded-lg text-gray-400 hover:text-white hover:bg-[#262626] transition-colors disabled:opacity-50"
            aria-label="Close dialog"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Input Form */}
        <form onSubmit={handleSubmit}>
          <div className="p-5 space-y-3">
            <div>
              <label className="block text-[11px] font-semibold text-gray-300 uppercase tracking-wider mb-1.5">
                {inputLabel}
              </label>
              <input
                type="text"
                value={value}
                onChange={(e) => {
                  setValue(e.target.value);
                  if (error) setError(null);
                }}
                placeholder={placeholder}
                disabled={isLoading || submitting}
                className="w-full bg-[#1F1F1F] border border-[#333333] rounded-lg px-3.5 py-2.5 text-xs text-white placeholder-gray-500 focus:outline-none focus:border-[#D4AF37] focus:ring-1 focus:ring-[#D4AF37]/30 transition-colors font-medium"
                autoFocus
              />
            </div>
            {error && (
              <p className="text-xs text-red-400 flex items-center gap-1.5 pt-0.5">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                <span>{error}</span>
              </p>
            )}
          </div>

          {/* Actions */}
          <div className="flex items-center justify-end space-x-3 p-4 bg-[#121212] border-t border-[#262626]">
            <button
              type="button"
              onClick={onClose}
              disabled={isLoading || submitting}
              className="px-4 py-2 rounded-lg text-xs font-semibold text-gray-300 bg-[#222222] hover:bg-[#2C2C2C] hover:text-white border border-[#333333] transition-colors disabled:opacity-50"
            >
              {cancelText}
            </button>
            <button
              type="submit"
              disabled={!value.trim() || isLoading || submitting}
              className="flex items-center space-x-2 px-5 py-2 rounded-lg text-xs font-bold text-black bg-[#D4AF37] hover:bg-[#E5C158] transition-all shadow-lg shadow-[#D4AF37]/20 disabled:opacity-40 disabled:cursor-not-allowed"
            >
              {(isLoading || submitting) && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>{confirmText}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
