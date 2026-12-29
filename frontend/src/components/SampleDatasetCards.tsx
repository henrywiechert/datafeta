// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React, { useState } from 'react';
import { ButtonBase } from '@mui/material';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import type { DemoDataset } from '../services/api';
import styles from './SampleDatasetCards.module.css';

interface SampleDatasetCardsProps {
  datasets: DemoDataset[];
  /** Id of the sample that is connected, if any. */
  openId?: string;
  disabled: boolean;
  /** Show only a line to unfold the cards, unless a sample is open. */
  collapsible: boolean;
  onOpen: (dataset: DemoDataset) => void;
}

/** The start page's sample datasets; each opens with ready-made sheets. */
export const SampleDatasetCards: React.FC<SampleDatasetCardsProps> = ({
  datasets, openId, disabled, collapsible, onOpen,
}) => {
  const [unfolded, setUnfolded] = useState<boolean>();
  const showsCards = !collapsible || (unfolded ?? Boolean(openId));
  const title = 'Explore a sample dataset';
  const heading = (
    <h3 id="sample-datasets-title" className={styles.title}>
      {collapsible ? (
        <ButtonBase className={styles.toggle} aria-expanded={showsCards} onClick={() => setUnfolded(!showsCards)}>
          {showsCards ? <ExpandMoreIcon fontSize="small" /> : <ChevronRightIcon fontSize="small" />}
          {title}
        </ButtonBase>
      ) : title}
    </h3>
  );
  if (!showsCards) return <section className={styles.folded}>{heading}</section>;

  return (
    <section className={styles.section} aria-labelledby="sample-datasets-title">
      {heading}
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
};
