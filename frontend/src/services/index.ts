// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
/**
 * Services Index
 * 
 * Legacy aggregate export kept for compatibility.
 *
 * Import convention: new code should import service singletons/helpers from
 * their concrete modules (for example `services/configurationService`)
 * so dependencies remain explicit.
 */

// Arrow adapters/utilities
export { arrowTableToRows, normalizeArrowValue } from './arrowResultAdapter';

// Optimization Hint Generator (existing)
export { 
  generateOptimizationHints,
  generateOptimizationHintsFromFields,
} from './optimizationHintGenerator';
export type { OptimizationPreference } from './optimizationHintGenerator';

// Configuration Service (existing)
export { 
  exportConfiguration,
  importConfiguration,
  validateConfiguration,
  sanitizeConnectionDetails,
  saveConfigFile,
  downloadConfigFile,
  readFileAsText,
  reconstructConnectionDetails,
} from './configurationService';

