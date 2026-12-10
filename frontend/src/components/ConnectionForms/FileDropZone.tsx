// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
/**
 * FileDropZone - A file input that also accepts files dropped onto it.
 * Dropped files are filtered by the same `accept` extension list the input
 * uses (browsers do not enforce `accept` for drops) and handed to `onFiles`.
 */

import React, { ChangeEvent, DragEvent, ReactNode, useRef, useState } from 'react';
import styles from '../../pages/DataSourceSelectionPage.module.css';

interface FileDropZoneProps {
  label: ReactNode;
  /** Comma-separated extension list, as for `<input accept>` (e.g. ".csv,.gz"). */
  accept: string;
  multiple?: boolean;
  disabled: boolean;
  onFiles: (files: File[] | null) => void;
  children?: ReactNode;
}

function matchesAccept(file: File, accept: string): boolean {
  const name = file.name.toLowerCase();
  return accept.split(',').some((ext) => name.endsWith(ext.trim().toLowerCase()));
}

export function FileDropZone({
  label,
  accept,
  multiple = false,
  disabled,
  onFiles,
  children,
}: FileDropZoneProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [isDragOver, setIsDragOver] = useState(false);
  const [rejected, setRejected] = useState(false);

  const handleInputChange = (event: ChangeEvent<HTMLInputElement>) => {
    setRejected(false);
    const files = event.target.files;
    onFiles(files && files.length > 0 ? Array.from(files) : null);
  };

  const handleDragOver = (event: DragEvent<HTMLDivElement>) => {
    if (disabled) return;
    event.preventDefault(); // required to allow a drop
    setIsDragOver(true);
  };

  const handleDragLeave = (event: DragEvent<HTMLDivElement>) => {
    // Ignore leave events fired when moving over child elements.
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
      setIsDragOver(false);
    }
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDragOver(false);
    if (disabled) return;

    const dropped = Array.from(event.dataTransfer.files);
    const accepted = dropped.filter((file) => matchesAccept(file, accept));
    const files = multiple ? accepted : accepted.slice(0, 1);
    setRejected(dropped.length > 0 && files.length === 0);
    if (files.length === 0) return;

    // Keep the native input's "chosen file" text in sync where the browser allows it.
    try {
      const transfer = new DataTransfer();
      files.forEach((file) => transfer.items.add(file));
      if (inputRef.current) inputRef.current.files = transfer.files;
    } catch {
      /* DataTransfer constructor unavailable; the "Selected:" line still reflects the drop. */
    }
    onFiles(files);
  };

  return (
    <div
      className={`${styles.fileUpload} ${styles.fileDropZone} ${isDragOver ? styles.fileDropZoneActive : ''}`}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      <label className={styles.label}>{label}</label>
      <input
        ref={inputRef}
        type="file"
        accept={accept}
        multiple={multiple}
        onChange={handleInputChange}
        disabled={disabled}
        className={styles.input}
      />
      <div className={styles.demoHint}>or drag and drop {multiple ? 'files' : 'a file'} here</div>
      {rejected && <div className={styles.errorMessage}>Unsupported file type.</div>}
      {children}
    </div>
  );
}
