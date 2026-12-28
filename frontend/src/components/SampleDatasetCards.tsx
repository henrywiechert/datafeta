// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React from 'react';
import { ButtonBase } from '@mui/material';
import type { DemoDataset } from '../services/api';
import styles from './SampleDatasetCards.module.css';

interface SampleDatasetCardsProps {
  datasets: DemoDataset[];
  /** Id of the sample that is connected, if any. */
  openId?: string;
  disabled: boolean;
  onOpen: (dataset: DemoDataset) => void;
}

/** The start page's sample datasets; each opens with ready-made sheets. */
export const SampleDatasetCards: React.FC<SampleDatasetCardsProps> = ({ datasets, openId, disabled, onOpen }) => (
  <section className={styles.section} aria-labelledby="sample-datasets-title">
    <h3 id="sample-datasets-title" className={styles.title}>Explore a sample dataset</h3>
    <p className={styles.intro}>No file needed. The sheets are ready to look at and to change.</p>
    <div className={styles.cards}>
      {datasets.map((dataset) => (
        <ButtonBase
          key={dataset.id}
          className={styles.card}
          disabled={disabled}
          onClick={() => onOpen(dataset)}
        >
          <span className={styles.cardHeader}>
            <span>{dataset.label}</span>
            <span className={styles.open}>{dataset.id === openId ? 'Open again' : 'Open'}</span>
          </span>
          {dataset.description && <span className={styles.description}>{dataset.description}</span>}
          {dataset.tags && dataset.tags.length > 0 && (
            <span className={styles.tags}>
              {dataset.tags.map((tag) => <span key={tag} className={styles.tag}>{tag}</span>)}
            </span>
          )}
        </ButtonBase>
      ))}
    </div>
  </section>
);
