'use client';

import React, { useState } from 'react';
import {
  doc,
  updateDoc,
  serverTimestamp
} from 'firebase/firestore';
import { db } from '@/src/lib/firebase';
import { COLLECTIONS, ChangeRequestDocument } from '@/src/config/schema';
import {
  X,
  AlertOctagon,
  AlertCircle,
  Loader2,
  FileText
} from 'lucide-react';

export interface RejectChangeRequestModalProps {
  isOpen: boolean;
  onClose: () => void;
  changeRequest: ChangeRequestDocument | any;
  onRejected?: (requestId: string) => void;
  currentUser?: any;
}

export default function RejectChangeRequestModal({
  isOpen,
  onClose,
  changeRequest,
  onRejected,
  currentUser
}: RejectChangeRequestModalProps) {
  const [rejectionReason, setRejectionReason] = useState<string>('');
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string>('');

  if (!isOpen || !changeRequest) return null;

  const projectNumber = changeRequest.projectNumber || 'PROJ-???';
  const fieldToChange = changeRequest.fieldToChange || 'Field';
  const requestedValue = changeRequest.requestedValue;

  const handleConfirmRejection = async () => {
    if (!changeRequest.id) {
      setErrorMsg('Change request ID is missing.');
      return;
    }

    try {
      setSubmitting(true);
      setErrorMsg('');

      const rejectedByEmail = currentUser?.email || currentUser?.name || 'Executive Lead';
      const cleanReason = rejectionReason.trim() || 'Declined during executive review.';

      const changeReqRef = doc(db, COLLECTIONS.CHANGE_REQUESTS, changeRequest.id);
      await updateDoc(changeReqRef, {
        status: 'rejected',
        rejectionReason: cleanReason,
        rejectedBy: rejectedByEmail,
        resolvedAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      });

      onRejected?.(changeRequest.id);
      onClose();
    } catch (err: any) {
      console.error('handleConfirmRejection error:', err);
      setErrorMsg(err?.message || 'Failed to reject change request. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md overflow-y-auto animate-in fade-in duration-200"
    >
      <div className="relative w-full max-w-md bg-[#141414] text-gray-100 rounded-2xl border border-red-500/30 shadow-2xl overflow-hidden my-6">
        {/* Header */}
        <div className="flex items-center justify-between p-5 bg-[#181818] border-b border-[#262626]">
          <div className="flex items-center space-x-3">
            <div className="p-2.5 rounded-xl bg-red-500/10 text-red-400 border border-red-500/20">
              <AlertOctagon className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-white tracking-wide">
                Reject Change Request
              </h2>
              <p className="text-xs text-gray-400 mt-0.5">
                Decline proposed field modification on <strong className="text-gray-300">{projectNumber}</strong>
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            disabled={submitting}
            className="p-1 rounded-lg text-gray-400 hover:text-white hover:bg-[#262626] transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4">
          {errorMsg && (
            <div className="flex items-center space-x-2 p-3 bg-red-950/40 border border-red-500/40 rounded-xl text-red-300 text-xs">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Context pill */}
          <div className="p-3 bg-[#1A1A1A] rounded-xl border border-[#2B2B2B] text-xs space-y-1">
            <div className="flex justify-between items-center text-[11px]">
              <span className="text-gray-400">Target Field:</span>
              <span className="font-semibold text-white">{fieldToChange}</span>
            </div>
            <div className="flex justify-between items-center text-[11px]">
              <span className="text-gray-400">Proposed Value:</span>
              <span className="font-mono text-emerald-400 font-semibold">{String(requestedValue ?? '—')}</span>
            </div>
          </div>

          {/* Rejection Reason Input */}
          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-gray-300">
              Rejection Reason &amp; Feedback
            </label>
            <textarea
              rows={4}
              value={rejectionReason}
              onChange={(e) => setRejectionReason(e.target.value)}
              placeholder="Explain to the project coordinator why this change is declined (e.g., requires customer contract addendum, invalid capacity slab)..."
              disabled={submitting}
              className="w-full bg-[#1A1A1A] border border-[#333333] text-white text-xs rounded-xl p-3 focus:border-red-500 focus:ring-1 focus:ring-red-500/30 transition-colors leading-relaxed placeholder-gray-500 resize-none"
            />
            <span className="text-[10px] text-gray-500 block">
              This reason will be stamped in the audit trail and visible to the requester.
            </span>
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end space-x-3 p-4 bg-[#181818] border-t border-[#262626]">
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="px-4 py-2 rounded-lg text-xs font-semibold text-gray-300 bg-[#222222] hover:bg-[#2C2C2C] hover:text-white border border-[#333333] transition-colors"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleConfirmRejection}
            disabled={submitting}
            className="flex items-center space-x-2 px-4 py-2 rounded-lg text-xs font-bold bg-red-600 hover:bg-red-500 text-white shadow-lg shadow-red-600/20 transition-all disabled:opacity-50"
          >
            {submitting ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>Recording...</span>
              </>
            ) : (
              <>
                <AlertOctagon className="w-3.5 h-3.5" />
                <span>Confirm Rejection</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
