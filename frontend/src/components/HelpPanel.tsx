// Copyright (c) 2024-2026 Henry Wiechert (datafeta.io). SPDX-License-Identifier: AGPL-3.0-only
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Accordion, AccordionDetails, AccordionSummary, Box, Dialog, DialogTitle, IconButton, Link, Tooltip, Typography } from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import { useHelpPanelStore, type HelpPage } from '../stores';
import { HelpPageContent, HelpTopic, parseHelpPage } from '../utils/helpTopics';

const PANEL_WIDTH_PX = 340;
/**
 * In a narrower window the panel lies over the edge of the chart. Beside the page it would leave
 * the sheet less room than its side panels need, and one of them would collapse.
 */
const BESIDE_PAGE_FROM_PX = 1340;

/** One topic's text and clip. The clip plays by itself, unless the system asks for less motion; a click enlarges it. */
function TopicBody({ topic }: { topic: HelpTopic }) {
  const ref = useRef<HTMLDivElement>(null);
  const [enlargedClip, setEnlargedClip] = useState<string | null>(null);

  useEffect(() => {
    const video = ref.current?.querySelector('video');
    if (!video) return;
    const enlarge = () => {
      video.pause();
      setEnlargedClip(video.src);
    };
    const enlargeByKey = (event: KeyboardEvent) => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      event.preventDefault();
      enlarge();
    };
    // Too small here for the browser's own controls.
    video.controls = false;
    video.tabIndex = 0;
    video.setAttribute('role', 'button');
    video.setAttribute('aria-label', `Enlarge the clip: ${topic.title}`);
    video.title = 'Click to enlarge';
    video.addEventListener('click', enlarge);
    video.addEventListener('keydown', enlargeByKey);
    if (!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      // Rejected when the browser blocks autoplay; the poster stays, and a click still opens the clip.
      video.play()?.catch(() => {});
    }
    return () => {
      video.removeEventListener('click', enlarge);
      video.removeEventListener('keydown', enlargeByKey);
    };
  }, [topic]);

  // Memoized: a new object would make React write the HTML again and restart the clip.
  const html = useMemo(() => ({ __html: topic.html }), [topic.html]);

  return (
    <>
      <Box
        ref={ref}
        sx={{
          fontSize: '0.8rem',
          lineHeight: 1.5,
          '& video': {
            display: 'block', width: '100%', borderRadius: 1, border: 1, borderColor: 'divider', cursor: 'zoom-in',
          },
          '& ol, & ul': { pl: 2.5, my: 1 },
          '& li': { mb: 0.5 },
          '& p': { my: 1 },
          '& pre, & code': { fontSize: '0.7rem', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' },
          '& a': { color: 'primary.main' },
        }}
        dangerouslySetInnerHTML={html}
      />
      <Dialog
        open={enlargedClip !== null}
        onClose={() => setEnlargedClip(null)}
        maxWidth="lg"
        fullWidth
        onKeyDown={(event) => event.stopPropagation()}
      >
        <DialogTitle>{topic.title}</DialogTitle>
        {enlargedClip && (
          <Box component="video" src={enlargedClip} autoPlay loop muted playsInline controls sx={{ display: 'block', width: '100%' }} />
        )}
      </Dialog>
    </>
  );
}

function HelpPageView({ page, onClose }: { page: HelpPage; onClose: () => void }) {
  const url = `/help/${page}/`;
  const [content, setContent] = useState<HelpPageContent | null>(null);
  const [failed, setFailed] = useState(false);
  const [openTopic, setOpenTopic] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetch(url, { signal: controller.signal })
      .then(async (response) => {
        const parsed = response.ok ? parseHelpPage(await response.text(), new URL(url, window.location.href).href) : null;
        if (controller.signal.aborted) return;
        if (!parsed) {
          setFailed(true);
          return;
        }
        setContent(parsed);
        setOpenTopic(parsed.topics[0]?.id ?? null);
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => controller.abort();
  }, [url]);

  return (
    <Box
      component="aside"
      aria-label="Help"
      onKeyDown={(event: React.KeyboardEvent) => {
        if (event.key === 'Escape') onClose();
      }}
      sx={{
        width: PANEL_WIDTH_PX,
        flexShrink: 0,
        overflow: 'auto',
        textAlign: 'left',
        borderLeft: 1,
        borderColor: 'divider',
        bgcolor: 'background.paper',
        color: 'text.primary',
        [`@media (max-width: ${BESIDE_PAGE_FROM_PX - 1}px)`]: {
          position: 'absolute', top: 0, right: 0, bottom: 0, zIndex: 'drawer', boxShadow: 8,
        },
      }}
    >
      <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', pl: 2, pr: 1, py: 1 }}>
        <Typography component="h2" variant="subtitle1" sx={{ fontWeight: 600 }}>{content?.title ?? 'Help'}</Typography>
        <Tooltip title="Close help">
          <IconButton size="small" aria-label="Close help" onClick={onClose}>
            <CloseIcon fontSize="small" />
          </IconButton>
        </Tooltip>
      </Box>
      {failed && (
        <Typography variant="body2" color="text.secondary" sx={{ px: 2 }}>
          The user manual is not available on this server.
        </Typography>
      )}
      {content?.topics.map((topic) => (
        <Accordion
          key={topic.id}
          disableGutters
          elevation={0}
          square
          expanded={openTopic === topic.id}
          onChange={(_, expanded) => setOpenTopic(expanded ? topic.id : null)}
          TransitionProps={{ unmountOnExit: true }}
        >
          <AccordionSummary expandIcon={<ExpandMoreIcon fontSize="small" />}>
            <Typography variant="body2" sx={{ fontWeight: 600 }}>{topic.title}</Typography>
          </AccordionSummary>
          <AccordionDetails sx={{ pt: 0 }}>
            <TopicBody topic={topic} />
          </AccordionDetails>
        </Accordion>
      ))}
      {content && (
        <Typography variant="body2" sx={{ px: 2, py: 1.5 }}>
          <Link href={url} target="_blank" rel="noopener noreferrer">Open in the user manual</Link>
        </Typography>
      )}
    </Box>
  );
}

/** Help beside the page, so that it can be read while working. Its text and clips come from the user manual. */
export default function HelpPanel() {
  const page = useHelpPanelStore((state) => state.page);
  const close = useHelpPanelStore((state) => state.close);
  return page ? <HelpPageView key={page} page={page} onClose={close} /> : null;
}
