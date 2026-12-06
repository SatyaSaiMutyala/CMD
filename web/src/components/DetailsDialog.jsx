import Alert from '@mui/material/Alert'
import Box from '@mui/material/Box'
import Button from '@mui/material/Button'
import Dialog from '@mui/material/Dialog'
import DialogActions from '@mui/material/DialogActions'
import DialogContent from '@mui/material/DialogContent'
import DialogTitle from '@mui/material/DialogTitle'
import Grid from '@mui/material/Grid'
import Stack from '@mui/material/Stack'
import Typography from '@mui/material/Typography'
import { useState } from 'react'
import { findSoftware } from '../data/registry.js'
import { useHub } from '../state/hubContext.js'
import { useCreateFileLinkMutation, useGetItemQuery } from '../store/api.js'
import AssetPreview from './AssetPreview.jsx'
import { ToneChip } from './bits.jsx'
import ZipContents from './ZipContents.jsx'

function Section({ title, children }) {
  return (
    <Box>
      <Typography variant="eyebrow" sx={{ color: 'text.secondary', display: 'block', mb: 0.75 }}>
        {title}
      </Typography>
      {children}
    </Box>
  )
}

const rowSx = (first) => ({ py: 1, borderTop: first ? 0 : '1px solid', borderColor: 'hub.line2' })

const BADGE_TONES = ['ok', 'bad', 'warn', 'info', 'accent']

/* One section of an item that lays itself out (Sales Pulse 2.0): label and
   value rows, small cards with a status on each, or a paragraph. */
function ItemSection({ section }) {
  return (
    <Section title={section.title}>
      {section.rows.map((row, i) => (
        <Stack key={`${row.label}-${i}`} direction="row" sx={{ justifyContent: 'space-between', gap: 2, ...rowSx(!i) }}>
          <Typography variant="body2" sx={{ color: 'text.secondary', flexShrink: 0, maxWidth: '45%' }}>
            {row.label}
          </Typography>
          <Box sx={{ textAlign: 'right', minWidth: 0 }}>
            <Typography variant="body2" sx={{ fontWeight: 700, wordBreak: 'break-word' }}>
              {row.value}
            </Typography>
            {row.sub ? (
              <Typography variant="caption" sx={{ color: 'text.secondary', display: 'block' }}>
                {row.sub}
              </Typography>
            ) : null}
          </Box>
        </Stack>
      ))}
      {section.blocks.length ? (
        <Stack spacing={1} sx={{ mt: section.rows.length ? 1 : 0 }}>
          {section.blocks.map((block, i) => (
            <Box key={`${block.title}-${i}`} sx={{ px: 1.5, py: 1.25, border: '1px solid', borderColor: 'hub.line2', borderRadius: '8px' }}>
              <Stack direction="row" sx={{ alignItems: 'flex-start', justifyContent: 'space-between', gap: 1.5 }}>
                <Typography variant="body2" sx={{ fontWeight: 700, wordBreak: 'break-word' }}>
                  {block.title}
                </Typography>
                {block.badge ? <ToneChip tone={BADGE_TONES.includes(block.tone) ? block.tone : 'neutral'}>{block.badge}</ToneChip> : null}
              </Stack>
              {block.lines.map((text, n) => (
                <Typography key={n} variant="body2" sx={{ color: 'text.secondary', mt: 0.25, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
                  {text}
                </Typography>
              ))}
            </Box>
          ))}
        </Stack>
      ) : null}
      {section.text ? (
        <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
          {section.text}
        </Typography>
      ) : null}
      {section.note ? (
        <Typography variant="caption" sx={{ color: 'text.secondary', display: 'block', mt: 1 }}>
          {section.note}
        </Typography>
      ) : null}
    </Section>
  )
}

/* One approval in full: the figures behind it, the note from the desk that
   raised it, the attached documents (each opens in a new tab) and the latest
   activity. Approve and Send back are here too, so the CMD can read the
   paperwork and decide without going back to the list. */
export default function DetailsDialog() {
  const { detail } = useHub()
  if (!detail) return null
  // Keyed so each item starts with a clean slate
  return <Details key={`${detail.swId}:${detail.id}`} />
}

function Details() {
  const { detail, closeDetail, openSheet } = useHub()
  const { data, error, isFetching, refetch } = useGetItemQuery({ swId: detail.swId, id: detail.id })
  const [createFileLink] = useCreateFileLinkMutation()
  const [opening, setOpening] = useState(null) // id of the document being opened
  const [fileError, setFileError] = useState(null)
  const [inside, setInside] = useState(null) // id of the zip being looked into

  const sw = findSoftware(detail.swId)
  const stage = sw.stages.find((x) => x.key === detail.stage)
  // The stage's own word for going forward ("Publish"); at the release stage
  // it is releasing the payment
  const approveLabel = (stage && stage.approveLabel) || (stage && stage.key === 'rel' ? 'Release payment' : 'Approve')

  // `docId` names the document: its own id, "<id>!save" to download it, or a
  // file inside a zip (see ZipContents)
  const openDocument = async (docId) => {
    setOpening(docId)
    setFileError(null)
    // Opened now, while the click still counts, so the browser does not block
    // the new tab; the address is filled in once the link has been made.
    const tab = window.open('', '_blank')
    try {
      const url = await createFileLink({ swId: detail.swId, id: detail.id, docId }).unwrap()
      if (tab) tab.location.replace(url)
      else window.location.assign(url)
    } catch (e) {
      if (tab) tab.close()
      setFileError((e && e.message) || 'That document could not be opened.')
    } finally {
      setOpening(null)
    }
  }

  const decide = (type) => {
    const { swId, stage: stageKey, id } = detail
    closeDetail()
    openSheet(type, swId, stageKey, id)
  }

  let body
  if (!data && isFetching) {
    body = <Typography sx={{ color: 'text.secondary' }}>Loading the details…</Typography>
  } else if (!data) {
    body = (
      <Alert
        severity="error"
        action={
          <Button color="inherit" size="small" onClick={refetch}>
            Try again
          </Button>
        }
      >
        {(error && error.message) || 'Could not load the details.'}
      </Alert>
    )
  } else {
    // The first zip on the item is open from the start when the file itself
    // is one: looking inside is that file's preview
    const lookingIn = inside === null && data.preview && data.preview.kind === 'zip' ? 'master' : inside
    body = (
      <Grid container columns={12} spacing={3}>
        {data.preview && data.preview.url ? (
          <Grid size={12}>
            <AssetPreview preview={data.preview} name={data.party} />
          </Grid>
        ) : null}
        {data.sections ? (
          <Grid size={{ xs: 12, md: 7 }}>
            <Stack spacing={2.5}>
              {data.sections.map((section, i) => (
                <ItemSection key={`${section.title}-${i}`} section={section} />
              ))}
            </Stack>
          </Grid>
        ) : (
        <Grid size={{ xs: 12, md: 6 }}>
          <Section title={data.factsTitle || 'Figures'}>
            {data.facts.map(([label, value], i) => (
              <Stack key={label} direction="row" sx={{ justifyContent: 'space-between', gap: 2, ...rowSx(!i) }}>
                <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                  {label}
                </Typography>
                <Typography variant="body2" sx={{ fontWeight: 700, textAlign: 'right' }}>
                  {value}
                </Typography>
              </Stack>
            ))}
          </Section>
        </Grid>
        )}
        <Grid size={{ xs: 12, md: data.sections ? 5 : 6 }}>
          <Stack spacing={2.5}>
            {/* An item with nothing attached (most Sales Pulse 2.0 kinds) has no Documents heading */}
            {data.sections && !data.documents.length ? null : (
            <Section title={data.documentsTitle || 'Documents'}>
              {data.documents.length ? (
                data.documents.map((doc, i) => (
                  <Box key={doc.id} sx={rowSx(!i)}>
                    <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between', gap: 1.5 }}>
                      <Box sx={{ minWidth: 0 }}>
                        <Typography variant="body2" sx={{ fontWeight: 600, wordBreak: 'break-word' }}>
                          {doc.name}
                        </Typography>
                        <Typography variant="caption" sx={{ color: 'text.secondary', display: 'block' }}>
                          {[doc.group, doc.size, doc.source].filter(Boolean).join(' · ')}
                        </Typography>
                        {doc.note ? (
                          <Typography variant="caption" sx={{ color: 'text.secondary', fontStyle: 'italic', display: 'block' }}>
                            “{doc.note}”
                          </Typography>
                        ) : null}
                      </Box>
                      <Stack direction="row" spacing={0.75} sx={{ flexShrink: 0 }}>
                        {/* What can be done with a file depends on what it is (a
                            source that does not say gets the plain Open) */}
                        {doc.kind === 'zip' ? (
                          <Button variant="outlined" size="small" onClick={() => setInside(lookingIn === doc.id ? '' : doc.id)}>
                            {lookingIn === doc.id ? 'Close' : 'Look inside'}
                          </Button>
                        ) : null}
                        {!doc.kind || ['image', 'pdf', 'video', 'audio'].includes(doc.kind) ? (
                          <Button variant="outlined" size="small" disabled={!!opening} onClick={() => openDocument(doc.id)}>
                            {opening === doc.id ? 'Opening…' : 'Open'}
                          </Button>
                        ) : null}
                        {doc.kind ? (
                          <Button variant="text" size="small" disabled={!!opening} onClick={() => openDocument(`${doc.id}!save`)}>
                            {opening === `${doc.id}!save` ? '…' : 'Download'}
                          </Button>
                        ) : null}
                      </Stack>
                    </Stack>
                    {doc.kind === 'zip' && lookingIn === doc.id ? (
                      <ZipContents swId={detail.swId} id={detail.id} docId={doc.id} onOpen={openDocument} opening={opening} />
                    ) : null}
                  </Box>
                ))
              ) : (
                <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                  No documents are attached to this item.
                </Typography>
              )}
              {data.documentsNote ? (
                <Typography variant="caption" sx={{ color: 'text.secondary', display: 'block', mt: 1 }}>
                  {data.documentsNote}
                </Typography>
              ) : null}
              {fileError ? (
                <Alert severity="error" sx={{ mt: 1 }}>
                  {fileError}
                </Alert>
              ) : null}
            </Section>
            )}

            {data.notes ? (
              <Section title="Note">
                <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap' }}>
                  {data.notes}
                </Typography>
              </Section>
            ) : null}

            {data.activity.length ? (
              <Section title="Recent activity">
                {data.activity.map((a, i) => (
                  <Box key={`${a.at}-${i}`} sx={rowSx(!i)}>
                    <Typography variant="body2">{a.msg}</Typography>
                    <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                      {[a.who, a.at].filter(Boolean).join(' · ')}
                    </Typography>
                  </Box>
                ))}
              </Section>
            ) : null}
          </Stack>
        </Grid>
      </Grid>
    )
  }

  return (
    <Dialog open onClose={closeDetail} maxWidth="md" fullWidth scroll="paper" aria-label="Details">
      <DialogTitle sx={{ pb: 1 }}>
        <Typography variant="mono" sx={{ display: 'block', fontWeight: 600, color: 'hub.info' }}>
          {(data && data.ref) || detail.id} · {sw.name}
          {data && data.stageName ? ` · ${data.stageName}` : ''}
        </Typography>
        {data ? data.party : 'Details'}
      </DialogTitle>
      <DialogContent dividers>{body}</DialogContent>
      <DialogActions sx={{ px: 3, py: 2, gap: 1 }}>
        <Button onClick={closeDetail} sx={{ mr: 'auto' }}>
          Close
        </Button>
        {data && data.actions ? (
          // The item words its own decisions, and offers only those it allows
          <>
            {data.canReject ? (
              <Button variant={data.canSendBack ? 'text' : 'outlined'} color="error" onClick={() => decide('reject')}>
                {data.rejectLabel || 'Reject'}
              </Button>
            ) : null}
            {data.canSendBack ? (
              <Button variant="outlined" color="error" onClick={() => decide('back')}>
                {data.backLabel || 'Send back'}
              </Button>
            ) : null}
            {data.canApprove ? (
              <Button variant="contained" color="success" onClick={() => decide('approve')}>
                {data.approve || 'Approve'}
              </Button>
            ) : null}
          </>
        ) : data ? (
          <>
            {data.canSendBack === false ? (
              <Button variant="outlined" color="error" onClick={() => decide('reject')}>
                {stage.rejectLabel || 'Reject'}
              </Button>
            ) : (
              <Button variant="outlined" color="error" onClick={() => decide('back')}>
                Send back
              </Button>
            )}
            {data.canVerify ? (
              <Button variant="outlined" color="primary" onClick={() => decide('verify')}>
                Verify
              </Button>
            ) : null}
            <Button variant="contained" color="success" onClick={() => decide('approve')}>
              {approveLabel}
            </Button>
          </>
        ) : null}
      </DialogActions>
    </Dialog>
  )
}
