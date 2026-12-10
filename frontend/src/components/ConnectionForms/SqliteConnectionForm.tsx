// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
/**
 * SqliteConnectionForm - Upload a SQLite database file.
 * A single file contains the whole schema, so every table (and view) in it
 * becomes queryable and declared foreign keys are used for joins.
 */

import React from 'react';
import { SqliteFormState } from './types';
import styles from '../../pages/DataSourceSelectionPage.module.css';
import { SQLITE_FILE_ACCEPT } from '../../utils/uploadFileTypes';
import { FileDropZone } from './FileDropZone';

interface SqliteConnectionFormProps {
  state: SqliteFormState;
  onFileChange: (file: File | null) => void;
  disabled: boolean;
}

export function SqliteConnectionForm({
  state,
  onFileChange,
  disabled,
}: SqliteConnectionFormProps) {
  return (
    <div className={styles.formGroup}>
      <FileDropZone
        label="SQLite Database File (.sqlite, .sqlite3, .db)"
        accept={SQLITE_FILE_ACCEPT}
        disabled={disabled}
        onFiles={(files) => onFileChange(files?.[0] ?? null)}
      >
        {state.fileName && (
          <div className={styles.selectedFile}>Selected: {state.fileName}</div>
        )}
        <div className={styles.demoHint}>
          All tables and views in the file become queryable. The file is opened
          read-only and is never modified. It may be compressed (e.g. shop.db.gz,
          or a .zip containing a single database).
        </div>
      </FileDropZone>
    </div>
  );
}
