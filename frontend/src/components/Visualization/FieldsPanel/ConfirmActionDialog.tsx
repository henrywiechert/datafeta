// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React from 'react';
import {
  Button,
  ButtonProps,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Typography,
} from '@mui/material';

/** An action held back until the user confirms it. */
export type PendingConfirm = {
  title: string;
  detail: string;
  confirmLabel?: string;
  confirmColor?: ButtonProps['color'];
  onConfirm: () => void;
};

interface ConfirmActionDialogProps {
  pending: PendingConfirm | null;
  onClose: () => void;
}

/** Runs `pending.onConfirm` on confirm; either button closes the dialog. */
const ConfirmActionDialog: React.FC<ConfirmActionDialogProps> = ({ pending, onClose }) => {
  const handleConfirm = () => {
    pending?.onConfirm();
    onClose();
  };

  return (
    <Dialog open={!!pending} onClose={onClose} maxWidth="xs" fullWidth>
      <DialogTitle sx={{ fontSize: '0.9rem', pb: 1 }}>{pending?.title}</DialogTitle>
      <DialogContent sx={{ pb: 1 }}>
        <Typography variant="caption" sx={{ color: 'text.secondary' }}>
          {pending?.detail}
        </Typography>
      </DialogContent>
      <DialogActions>
        <Button size="small" onClick={onClose}>
          Cancel
        </Button>
        <Button size="small" color={pending?.confirmColor ?? 'error'} onClick={handleConfirm}>
          {pending?.confirmLabel ?? 'Remove'}
        </Button>
      </DialogActions>
    </Dialog>
  );
};

export default ConfirmActionDialog;
