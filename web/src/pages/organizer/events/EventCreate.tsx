import { useRef, useState, useEffect, useMemo, type BaseSyntheticEvent } from 'react'
import { useFormDraft } from '../../../hooks/useFormDraft'
import { useNavigate } from 'react-router-dom'
import { ArrowLeftOutline } from 'solar-icon-set'
import { motion } from 'framer-motion'
import { useForm, Controller, type FieldErrors } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { fadeUp, staggerContainer } from '../../../lib/animation'
import { errorSummary, fieldWrapperProps, formOf, scrollToFirstError } from '../../../lib/formErrors'
import { fromDatetimeLocalValue } from '../../../lib/dates'
import { useEventsStore } from '../../../stores/useEventsStore'
import { useAuthStore } from '../../../stores/useAuthStore'
import { supabase } from '../../../lib/supabase'
import { useChaptersStore } from '../../../stores/useChaptersStore'
import {
  makeEventSchema,
  MAX_XP_ADMIN,
  MAX_XP_OFFICER,
  type FormData,
  type CustomFormField,
  inputClass,
  labelClass,
  CATEGORY_OPTIONS,
  DEVCON_PROGRAM_OPTIONS,
  VISIBILITY_OPTIONS,
  ATTENDANCE_PTS,
  DEFAULT_VOLUNTEER_POINTS,
  TAG_MAX_LENGTH,
  DESCRIPTION_MAX_LENGTH,
  DESCRIPTION_MIN_LENGTH,
  SectionHeader,
  CustomFieldsBuilder,
  TicketPriceField,
  NoShowBufferField,
} from './eventFormConstants'
import type { Json } from '@devcon-plus/supabase'
import { MarkdownEditor } from '../../../components/MarkdownEditor'
import CoverImageUpload from '../../../components/CoverImageUpload'

// Flower-of-life pattern matching Rewards/Dashboard/Events
const TILE_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="60" height="60"><circle cx="0" cy="0" r="30" stroke="white" stroke-width="0.8" stroke-opacity="0.10" fill="none"/><circle cx="60" cy="0" r="30" stroke="white" stroke-width="0.8" stroke-opacity="0.10" fill="none"/><circle cx="0" cy="60" r="30" stroke="white" stroke-width="0.8" stroke-opacity="0.10" fill="none"/><circle cx="60" cy="60" r="30" stroke="white" stroke-width="0.8" stroke-opacity="0.10" fill="none"/><circle cx="30" cy="30" r="30" stroke="white" stroke-width="0.8" stroke-opacity="0.10" fill="none"/></svg>`
const PATTERN_BG = `url("data:image/svg+xml,${encodeURIComponent(TILE_SVG)}")`

// ── Component ─────────────────────────────────────────────────────────────────

type EventCreateDraft = FormData & {
  tags: string[]
  visibility: 'public' | 'unlisted' | 'draft'
  customFields: CustomFormField[]
  is_external: boolean
  external_registration_url: string
  url_is_tba: boolean
}

export function OrgEventCreate() {
  const navigate = useNavigate()
  const { createEvent } = useEventsStore()
  const { user, chapterName } = useAuthStore()

  const isAdmin = user?.role === 'hq_admin' || user?.role === 'super_admin'
  // Chapter officers cap attendance XP at 350; admins keep the original ceiling.
  const XP_CAP = isAdmin ? MAX_XP_ADMIN : MAX_XP_OFFICER
  const eventSchema = useMemo(() => makeEventSchema(XP_CAP), [XP_CAP])
  const { chapters, fetchChapters } = useChaptersStore()

  const { draft, saveDraft, clearDraft } = useFormDraft<EventCreateDraft>(
    'org-event-create',
    'local',
    { exclude: ['chapter_id'] },
  )

  // Cover image (managed by <CoverImageUpload />, kept here for submit)
  const [coverFile, setCoverFile] = useState<File | null>(null)
  const [coverUploadError, setCoverUploadError] = useState<string | null>(null)

  // Poster image — same pipeline as the cover, landscape aspect (managed by <CoverImageUpload />)
  const [posterFile, setPosterFile] = useState<File | null>(null)
  const [posterUploadError, setPosterUploadError] = useState<string | null>(null)

  // Tags (managed outside RHF)
  const [tags, setTags] = useState<string[]>((draft.tags as string[]) ?? [])
  const [tagInput, setTagInput] = useState('')

  // Visibility (managed outside RHF for segmented control feel)
  const [visibility, setVisibility] = useState<'public' | 'unlisted' | 'draft'>(
    (draft.visibility as 'public' | 'unlisted' | 'draft') ?? 'public',
  )

  // Custom registration form fields
  const [customFields, setCustomFields] = useState<CustomFormField[]>(
    (draft.customFields as CustomFormField[]) ?? [],
  )

  // External event
  const [isExternal, setIsExternal] = useState<boolean>(
    (draft.is_external as boolean) ?? false,
  )
  // "tba" sentinel means external but URL not yet known
  const savedUrl = (draft.external_registration_url as string) ?? ''
  const [urlIsTba, setUrlIsTba] = useState<boolean>(savedUrl === 'tba' || savedUrl === '')
  const [externalUrl, setExternalUrl] = useState<string>(
    savedUrl === 'tba' ? '' : savedUrl,
  )
  const [externalUrlError, setExternalUrlError] = useState<string | null>(null)

  const [submitError, setSubmitError] = useState<string | null>(null)

  const {
    register,
    handleSubmit,
    watch,
    setValue,
    control,
    getValues,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<FormData>({
    resolver: zodResolver(eventSchema),
    // We scroll to the first error ourselves (scrollToFirstError) so dropdowns,
    // program/category pills and the description editor are reached too.
    shouldFocusError: false,
    defaultValues: {
      title:             (draft.title             as string)  ?? '',
      description:       (draft.description       as string)  ?? '',
      location:          (draft.location          as string)  ?? '',
      event_date:        (draft.event_date         as string)  ?? '',
      end_date:          (draft.end_date           as string)  ?? '',
      category:          (draft.category           as FormData['category']) ?? undefined,
      devcon_category:   (draft.devcon_category    as FormData['devcon_category']) ?? undefined,
      points_value:      (draft.points_value       as number)  ?? 5,
      volunteer_points:  (draft.volunteer_points   as number)  ?? DEFAULT_VOLUNTEER_POINTS,
      requires_approval: (draft.requires_approval  as boolean) ?? false,
      is_chapter_locked: (draft.is_chapter_locked  as boolean) ?? true,
      is_free:           (draft.is_free            as boolean) ?? true,
      ticket_price_php:  (draft.ticket_price_php   as number)  ?? 0,
      capacity:          (draft.capacity           as number)  ?? undefined,
      no_show_buffer:    (draft.no_show_buffer     as number)  ?? 10,
      registration_closed: (draft.registration_closed as boolean) ?? false,
      chapter_id:        isAdmin ? ((draft.chapter_id as string) ?? '') : (user?.chapter_id ?? ''),
      visibility:        'public',
      tags:              [],
    },
  })

  // Fields currently flagged (schema + create-only checks + external URL).
  const errorCount = Object.keys(errors).length + (externalUrlError ? 1 : 0)

  const isFree     = watch('is_free')
  const category   = watch('category')
  const selectedChapterId = watch('chapter_id')
  // HQ events ("HQ — All Chapters") span every chapter, so "Lock to Chapter" doesn't apply.
  const isHqSelected = isAdmin && selectedChapterId === '__hq__'

  const submitStartRef = useRef<number | null>(null)
  const [submitStalled, setSubmitStalled] = useState(false)
  // SUBMIT_STALL_MS ≈ FETCH_TIMEOUT_MS (15s) × 2 attempts + 5s buffer
  const SUBMIT_STALL_MS = 35_000

  useEffect(() => {
    const handleVisibility = () => {
      if (
        document.visibilityState === 'visible' &&
        isSubmitting &&
        submitStartRef.current !== null &&
        Date.now() - submitStartRef.current > SUBMIT_STALL_MS
      ) {
        setSubmitStalled(true)
      }
    }
    document.addEventListener('visibilitychange', handleVisibility)
    return () => document.removeEventListener('visibilitychange', handleVisibility)
  }, [isSubmitting])

  // Auto-set attendance points when the organizer picks a category
  const prevCategoryRef = useRef<string | undefined>(undefined)
  if (category && category !== prevCategoryRef.current) {
    prevCategoryRef.current = category
    setValue('points_value', Math.min(ATTENDANCE_PTS[category], XP_CAP), { shouldValidate: false })
  }

  // Save RHF fields → draft whenever any field changes
  useEffect(() => {
    const { unsubscribe } = watch((values) => {
      saveDraft({ ...(values as Partial<FormData>), tags, visibility, customFields, is_external: isExternal, external_registration_url: urlIsTba ? 'tba' : externalUrl, url_is_tba: urlIsTba })
    })
    return unsubscribe
  }, [watch, saveDraft, tags, visibility, customFields, isExternal, externalUrl, urlIsTba])

  // Save outside-RHF state → draft whenever tags/visibility/customFields/external change
  useEffect(() => {
    saveDraft({ ...getValues(), tags, visibility, customFields, is_external: isExternal, external_registration_url: urlIsTba ? 'tba' : externalUrl, url_is_tba: urlIsTba })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tags, visibility, customFields, isExternal, externalUrl, urlIsTba])

  useEffect(() => {
    if (!isAdmin) return
    void fetchChapters()
  }, [isAdmin, fetchChapters])

  // HQ events are open to all chapters — keep the lock off so a stale "true"
  // (restored from a draft or left over after switching away from a chapter)
  // can never be submitted.
  useEffect(() => {
    if (isHqSelected) setValue('is_chapter_locked', false)
  }, [isHqSelected, setValue])

  // ── TagOutline handlers ──────────────────────────────────────────────────────────

  const handleTagKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      const val = tagInput.trim()
      if (val && val.length <= TAG_MAX_LENGTH && !tags.includes(val)) {
        setTags((prev) => [...prev, val])
      }
      setTagInput('')
    }
  }

  const removeTag = (tag: string) => {
    setTags((prev) => prev.filter((t) => t !== tag))
  }

  // ── Submit ────────────────────────────────────────────────────────────────

  // Required-on-create checks the shared schema can't express (Edit Event allows
  // legacy events without a program). Flags each failing field inline and
  // returns the names of the fields that failed.
  const checkCreateOnlyFields = (values: FormData): string[] => {
    const invalid: string[] = []
    if (!values.devcon_category) {
      setError('devcon_category', { type: 'manual', message: 'Please select a DEVCON Program.' })
      invalid.push('devcon_category')
    }
    if (isAdmin && !values.chapter_id) {
      setError('chapter_id', { type: 'manual', message: 'Please select a chapter or HQ.' })
      invalid.push('chapter_id')
    }
    if (isExternal && !urlIsTba) {
      const url = externalUrl.trim()
      let urlError: string | null = null
      if (!url) {
        urlError = 'Enter a valid URL or switch to TBA.'
      } else {
        try {
          new URL(url)
        } catch {
          urlError = 'Please enter a valid URL (e.g. https://example.com).'
        }
      }
      if (urlError) {
        setExternalUrlError(urlError)
        invalid.push('external_url')
      }
    }
    return invalid
  }

  // Save pressed with schema errors: flag the create-only fields too, so every
  // problem shows at once, then take the officer to the first one.
  const onInvalid = (formErrors: FieldErrors<FormData>, submitEvent?: BaseSyntheticEvent) => {
    setSubmitError(null)
    const extra = checkCreateOnlyFields(getValues())
    scrollToFirstError([...Object.keys(formErrors), ...extra], formOf(submitEvent))
  }

  const onSubmit = async (data: FormData, submitEvent?: BaseSyntheticEvent) => {
    const invalid = checkCreateOnlyFields(data)
    // `!data.devcon_category` is already covered by `invalid`; repeated here so
    // TypeScript narrows it to non-null for the payload below.
    if (invalid.length > 0 || !data.devcon_category) {
      setSubmitError(null)
      scrollToFirstError(invalid, formOf(submitEvent))
      return
    }
    if (!isAdmin && !user?.chapter_id) {
      setSubmitError('Your account is not linked to a chapter. Contact an admin.')
      return
    }
    setSubmitError(null)
    setExternalUrlError(null)
    setCoverUploadError(null)
    setPosterUploadError(null)
    setSubmitStalled(false)
    submitStartRef.current = Date.now()

    // Upload cover image (non-blocking on failure)
    let cover_image_url: string | null = null
    if (coverFile) {
      const safeName = coverFile.name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 100)
      const path = `${user.id}/${Date.now()}-${safeName}`
      const { data: uploadData, error: uploadError } = await supabase.storage
        .from('event-covers')
        .upload(path, coverFile)
      if (uploadError) {
        setCoverUploadError('Cover image upload failed — event will be saved without image.')
      } else {
        const { data: urlData } = supabase.storage
          .from('event-covers')
          .getPublicUrl(uploadData.path)
        cover_image_url = urlData.publicUrl
      }
    }

    // Upload poster image (non-blocking on failure)
    let poster_image_url: string | null = null
    if (posterFile) {
      const safeName = posterFile.name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 100)
      const path = `${user.id}/${Date.now()}-${safeName}`
      const { data: uploadData, error: uploadError } = await supabase.storage
        .from('event-covers')
        .upload(path, posterFile)
      if (uploadError) {
        setPosterUploadError('Poster image upload failed — event will be saved without image.')
      } else {
        const { data: urlData } = supabase.storage
          .from('event-covers')
          .getPublicUrl(uploadData.path)
        poster_image_url = urlData.publicUrl
      }
    }

    const rawChapterId = isAdmin ? data.chapter_id : (user?.chapter_id ?? '')
    const chapterId = isAdmin && rawChapterId === '__hq__' ? null : rawChapterId
    const isHqEvent = isAdmin && chapterId === null

    try {
      await createEvent({
        title:                       data.title,
        description:                 data.description,
        location:                    data.location,
        // datetime-local values are naive local wall-clock — convert to a UTC ISO
        // instant so the event doesn't shift a day when rendered in local time.
        event_date:                  fromDatetimeLocalValue(data.event_date) ?? data.event_date,
        end_date:                    fromDatetimeLocalValue(data.end_date),
        category:                    data.category,
        devcon_category:             data.devcon_category,
        tags,
        visibility:                  isExternal ? 'public' : visibility,
        is_free:                     isExternal ? true : data.is_free,
        ticket_price_php:            isExternal ? 0 : (data.is_free ? 0 : data.ticket_price_php),
        capacity:                    isExternal ? null : (data.capacity ?? null),
        no_show_buffer:              isExternal ? 0 : (data.no_show_buffer ?? 10),
        registration_closed:         isExternal ? false : data.registration_closed,
        points_value:                isExternal ? 0 : data.points_value,
        volunteer_points:            isExternal ? 0 : data.volunteer_points,
        requires_approval:           data.requires_approval,
        is_chapter_locked:           isHqEvent ? false : data.is_chapter_locked,
        is_external:                 isExternal,
        external_registration_url:   isExternal ? (urlIsTba ? 'tba' : externalUrl.trim()) : null,
        cover_image_url,
        poster_image_url,
        chapter_id:                  chapterId,
        custom_form_schema:          customFields.length > 0 ? customFields as unknown as Json : null,
      })
      submitStartRef.current = null
      clearDraft()
      navigate('/organizer/events')
    } catch (err) {
      submitStartRef.current = null
      setSubmitError(err instanceof Error ? err.message : 'Failed to create event. Please try again.')
    }
  }

  // ── Render ────────────────────────────────────────────────────────────────

  return (
    <div className="min-h-screen bg-slate-50 pb-10">
      {/* ── Header ── */}
      <header className="sticky top-0 z-50 flex flex-col pointer-events-none">
        {/* ── Glassmorphism Background ── */}
        <div className="absolute inset-0 backdrop-blur-md bg-slate-50/80 pointer-events-auto -z-10" />

        {/* ── Blue Background Container ── */}
        <div 
          className="bg-[#1152d4] relative overflow-hidden z-0 pointer-events-auto pb-[24px] pt-14"
          style={{ 
            clipPath: 'ellipse(100% 100% at 50% 0%)',
            backgroundImage: PATTERN_BG,
            backgroundSize: '60px 60px',
            backgroundPosition: 'top center',
            backgroundRepeat: 'repeat'
          }}
        >
          {/* Header Row: Title + Icons */}
          <div className="relative z-10 px-4 pb-4 flex items-center gap-3">
            <button
              onClick={() => navigate(-1)}
              className="w-10 h-10 rounded-full bg-white/20 backdrop-blur-md border border-white/30 flex items-center justify-center active:bg-white/40 transition-colors shadow-sm shrink-0"
            >
              <ArrowLeftOutline className="w-5 h-5" color="white" />
            </button>
            <h1 className="text-white text-[24px] font-semibold font-proxima leading-none tracking-tight">
              Create Event
            </h1>
          </div>
        </div>
      </header>

      <motion.form
        noValidate
        onSubmit={handleSubmit(onSubmit, onInvalid)}
        className="p-4 space-y-5 md:max-w-2xl md:mx-auto"
        variants={staggerContainer}
        initial="hidden"
        animate="visible"
      >
        {/* ── EVENT DETAILS ── */}
        <motion.div variants={fadeUp}>
          <SectionHeader title="Event Details" />
          <div className="space-y-4">
            <div {...fieldWrapperProps('title', !!errors.title)}>
              <label className={labelClass}>Event Title <span className="text-red normal-case">*</span></label>
              <input
                {...register('title')}
                className={inputClass}
                placeholder="e.g. DEVCON Summit Manila 2026"
              />
              {errors.title && (
                <p className="text-md3-label-md text-red mt-1">{errors.title.message}</p>
              )}
            </div>

            <div {...fieldWrapperProps('description', !!errors.description)}>
              <label className={labelClass}>Description <span className="text-red normal-case">*</span></label>
              <Controller
                name="description"
                control={control}
                render={({ field }) => (
                  <MarkdownEditor
                    value={field.value}
                    onChange={field.onChange as (value: string) => void}
                    error={errors.description?.message}
                    maxLength={DESCRIPTION_MAX_LENGTH}
                    minLength={DESCRIPTION_MIN_LENGTH}
                  />
                )}
              />
            </div>
          </div>
        </motion.div>

        {/* ── MEDIA ── */}
        <motion.div variants={fadeUp}>
          <SectionHeader title="Media" />

          <div>
            <label className={labelClass}>Header Image</label>
            <CoverImageUpload
              onChange={({ file }) => setCoverFile(file)}
              error={coverUploadError}
            />
          </div>

          <div className="mt-4">
            <label className={labelClass}>
              Event Poster <span className="text-slate-300 normal-case font-normal">optional, landscape</span>
            </label>
            <CoverImageUpload
              onChange={({ file }) => setPosterFile(file)}
              error={posterUploadError}
              aspect={16 / 9}
              label="poster image"
              recommendedText="Recommended: 1280 × 720 px (16:9), max 5 MB"
              modalTitle="Adjust poster"
            />
          </div>
        </motion.div>

        {/* ── CATEGORIZATION ── */}
        <motion.div variants={fadeUp}>
          <SectionHeader title="Categorization" />
          <div className="space-y-4">
            <div {...fieldWrapperProps('chapter_id', !!errors.chapter_id)}>
              <label className={labelClass}>Chapter <span className="text-red normal-case">*</span></label>
              <select
                {...register('chapter_id')}
                disabled={!isAdmin}
                className={`${inputClass} ${!isAdmin ? 'bg-slate-100 text-slate-500 cursor-not-allowed' : ''}`}
              >
                {!isAdmin && (
                  <option value={user?.chapter_id ?? ''}>
                    {chapterName ?? 'Your chapter'}
                  </option>
                )}
                {isAdmin && (
                  <>
                    <option value="">Select chapter…</option>
                    <option value="__hq__">HQ — All Chapters</option>
                    {['Luzon', 'Visayas', 'Mindanao'].map((region) => {
                      const group = chapters
                        .filter((c) => c.region === region)
                        .sort((a, b) => {
                          if (region === 'Luzon') {
                            if (a.name === 'Manila' && b.name !== 'Manila') return -1
                            if (b.name === 'Manila' && a.name !== 'Manila') return 1
                          }
                          return a.name.localeCompare(b.name)
                        })
                      if (!group.length) return null
                      return (
                        <optgroup key={region} label={region}>
                          {group.map((c) => (
                            <option key={c.id} value={c.id}>{c.name}</option>
                          ))}
                        </optgroup>
                      )
                    })}
                  </>
                )}
              </select>
              {errors.chapter_id && (
                <p className="text-md3-label-md text-red mt-1">{errors.chapter_id.message}</p>
              )}
              {!isAdmin && (
                <p className="text-md3-label-md text-slate-400 mt-1">
                  Chapter is locked to your organizer profile.
                </p>
              )}
            </div>

            {/* DEVCON Program */}
            <div {...fieldWrapperProps('devcon_category', !!errors.devcon_category)}>
              <label className={labelClass}>
                DEVCON Program <span className="text-red normal-case">*</span>
              </label>
              <Controller
                control={control}
                name="devcon_category"
                render={({ field }) => (
                  <div className="flex flex-wrap gap-2">
                    {DEVCON_PROGRAM_OPTIONS.map((opt) => {
                      const isSelected = field.value === opt.value
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => field.onChange(opt.value)}
                          style={isSelected ? { backgroundColor: opt.hex, borderColor: opt.hex } : undefined}
                          className={`px-3 py-1.5 rounded-full text-md3-label-md font-semibold border transition-colors ${
                            isSelected
                              ? opt.darkText ? 'text-slate-900' : 'text-white'
                              : 'bg-slate-50 text-slate-600 border-slate-200 hover:border-blue hover:text-blue'
                          }`}
                        >
                          {opt.label}
                        </button>
                      )
                    })}
                  </div>
                )}
              />
              {errors.devcon_category && (
                <p className="text-md3-label-md text-red mt-1">{errors.devcon_category.message}</p>
              )}
            </div>

            {/* Category radio pills */}
            <div {...fieldWrapperProps('category', !!errors.category)}>
              <label className={labelClass}>Category <span className="text-red normal-case">*</span></label>
              <Controller
                control={control}
                name="category"
                render={({ field }) => (
                  <div className="flex flex-wrap gap-2">
                    {CATEGORY_OPTIONS.map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => field.onChange(opt.value)}
                        className={`px-3 py-1.5 rounded-full text-md3-label-md font-semibold border transition-colors ${
                          field.value === opt.value
                            ? 'bg-blue text-white border-blue'
                            : 'bg-slate-50 text-slate-600 border-slate-200 hover:border-blue hover:text-blue'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                )}
              />
              {errors.category && (
                <p className="text-md3-label-md text-red mt-1">{errors.category.message}</p>
              )}
            </div>

            {/* Tags chip input */}
            <div>
              <label className={labelClass}>Tags <span className="text-slate-300 normal-case font-normal">optional</span></label>
              <input
                value={tagInput}
                onChange={(e) => setTagInput(e.target.value)}
                onKeyDown={handleTagKeyDown}
                placeholder="Type a tag, press Enter"
                className={inputClass}
                maxLength={TAG_MAX_LENGTH}
              />
              <p className="text-[10px] text-slate-400 mt-1">Max {TAG_MAX_LENGTH} chars per tag.</p>
              {tags.length > 0 && (
                <div className="flex flex-wrap gap-1.5 mt-2">
                  {tags.map((t) => (
                    <span
                      key={t}
                      className="inline-flex items-center gap-1 px-2 py-1 bg-blue/10 text-blue text-md3-label-md rounded-full"
                    >
                      {t}
                      <button
                        type="button"
                        onClick={() => removeTag(t)}
                        className="leading-none hover:text-blue-dark"
                      >
                        ×
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>
        </motion.div>

        {/* ── SCHEDULE ── */}
        <motion.div variants={fadeUp}>
          <SectionHeader title="Schedule" />
          <div className="space-y-4">
            <div {...fieldWrapperProps('location', !!errors.location)}>
              <label className={labelClass}>Location <span className="text-red normal-case">*</span></label>
              <input
                {...register('location')}
                className={inputClass}
                placeholder="Venue or Online"
              />
              {errors.location && (
                <p className="text-md3-label-md text-red mt-1">{errors.location.message}</p>
              )}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div {...fieldWrapperProps('event_date', !!errors.event_date)}>
                <label className={labelClass}>Start Date & Time <span className="text-red normal-case">*</span></label>
                <input
                  {...register('event_date')}
                  type="datetime-local"
                  className={inputClass}
                />
                {errors.event_date && (
                  <p className="text-md3-label-md text-red mt-1">{errors.event_date.message}</p>
                )}
              </div>

              <div {...fieldWrapperProps('end_date', !!errors.end_date)}>
                <label className={labelClass}>End Date & Time</label>
                <input
                  {...register('end_date')}
                  type="datetime-local"
                  className={inputClass}
                />
                {errors.end_date && (
                  <p className="text-md3-label-md text-red mt-1">{errors.end_date.message}</p>
                )}
              </div>
            </div>
          </div>
        </motion.div>

        {/* ── ACCESS SETTINGS ── */}
        <motion.div variants={fadeUp}>
          <SectionHeader title="Access Settings" />
          <div className="space-y-4">

            {/* External event toggle */}
            <div className="flex items-center gap-3 bg-slate-50 rounded-xl border border-slate-200 p-4">
              <input
                type="checkbox"
                id="is_external"
                checked={isExternal}
                onChange={(e) => {
                  setIsExternal(e.target.checked)
                  if (!e.target.checked) {
                    setExternalUrl('')
                    setExternalUrlError(null)
                  }
                }}
                className="w-4 h-4 accent-blue rounded"
              />
              <div>
                <label
                  htmlFor="is_external"
                  className="text-md3-body-md font-semibold text-slate-900 cursor-pointer"
                >
                  External Registration
                </label>
                <p className="text-md3-label-md text-slate-400 mt-0.5">
                  Members will be redirected to an external site to register. Ticket price, capacity, and XP are managed there.
                </p>
              </div>
            </div>

            {/* External URL — TBA toggle + URL input */}
            {isExternal && (
              <div className="space-y-3">
                <div>
                  <label className={labelClass}>Registration URL</label>
                  <div className="flex gap-3">
                    <button
                      type="button"
                      onClick={() => { setUrlIsTba(true); setExternalUrl(''); setExternalUrlError(null) }}
                      className={`flex-1 py-2 rounded-xl text-md3-label-md font-semibold border transition-colors ${
                        urlIsTba
                          ? 'bg-blue text-white border-blue'
                          : 'bg-slate-50 text-slate-600 border-slate-200 hover:border-blue hover:text-blue'
                      }`}
                    >
                      TBA
                    </button>
                    <button
                      type="button"
                      onClick={() => setUrlIsTba(false)}
                      className={`flex-1 py-2 rounded-xl text-md3-label-md font-semibold border transition-colors ${
                        !urlIsTba
                          ? 'bg-blue text-white border-blue'
                          : 'bg-slate-50 text-slate-600 border-slate-200 hover:border-blue hover:text-blue'
                      }`}
                    >
                      Has URL
                    </button>
                  </div>
                </div>

                {urlIsTba ? (
                  <p className="text-md3-label-md text-slate-400">
                    Members will see a "Coming Soon" button until you add the registration link.
                  </p>
                ) : (
                  <div {...fieldWrapperProps('external_url', !!externalUrlError)}>
                    <input
                      type="url"
                      value={externalUrl}
                      onChange={(e) => {
                        setExternalUrl(e.target.value)
                        if (externalUrlError) setExternalUrlError(null)
                      }}
                      className={inputClass}
                      placeholder="https://example.com/register"
                    />
                    {externalUrlError && (
                      <p className="text-md3-label-md text-red mt-1">{externalUrlError}</p>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Visibility segmented control — hidden for external events */}
            {!isExternal && (
              <div>
                <label className={labelClass}>Visibility</label>
                <div className="flex rounded-xl border border-slate-200 overflow-hidden">
                  {VISIBILITY_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setVisibility(opt.value)}
                      className={`flex-1 py-2 text-md3-label-md font-semibold transition-colors ${
                        visibility === opt.value
                          ? 'bg-blue text-white'
                          : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Requires approval toggle */}
            <div className="flex items-center gap-3 bg-slate-50 rounded-xl border border-slate-200 p-4">
              <input
                {...register('requires_approval')}
                type="checkbox"
                id="requires_approval"
                className="w-4 h-4 accent-blue rounded"
              />
              <div>
                <label
                  htmlFor="requires_approval"
                  className="text-md3-body-md font-semibold text-slate-900 cursor-pointer"
                >
                  Require Registration Approval
                </label>
                <p className="text-md3-label-md text-slate-400 mt-0.5">
                  Manually approve each registration before members receive their QR ticket.
                </p>
              </div>
            </div>

            {/* Chapter lock toggle — N/A for HQ events (they span every chapter) */}
            <div className={`flex items-center gap-3 bg-slate-50 rounded-xl border border-slate-200 p-4 ${isHqSelected ? 'opacity-60' : ''}`}>
              <input
                {...register('is_chapter_locked')}
                type="checkbox"
                id="is_chapter_locked"
                disabled={isHqSelected}
                className="w-4 h-4 accent-blue rounded disabled:cursor-not-allowed"
              />
              <div>
                <label
                  htmlFor="is_chapter_locked"
                  className={`text-md3-body-md font-semibold text-slate-900 ${isHqSelected ? 'cursor-not-allowed' : 'cursor-pointer'}`}
                >
                  Lock to Chapter
                </label>
                <p className="text-md3-label-md text-slate-400 mt-0.5">
                  {isHqSelected
                    ? 'HQ events are open to members from every chapter, so chapter locking does not apply.'
                    : 'Only members of your chapter can register for this event. Disable to allow members from any chapter to join.'}
                </p>
              </div>
            </div>

            {/* Ticket price — hidden for external events */}
            {!isExternal && (
              <TicketPriceField control={control} register={register} errors={errors} isFree={isFree} />
            )}

            {/* Capacity — hidden for external events */}
            {!isExternal && (
              <div {...fieldWrapperProps('capacity', !!errors.capacity)}>
                <label className={labelClass}>
                  Capacity <span className="text-slate-300 normal-case font-normal">optional</span>
                </label>
                <input
                  {...register('capacity')}
                  type="number"
                  min={1}
                  step={1}
                  className={inputClass}
                  placeholder="Unlimited"
                />
                {errors.capacity && (
                  <p className="text-md3-label-md text-red mt-1">{errors.capacity.message}</p>
                )}
              </div>
            )}

            {/* No-Show Buffer — how far past Capacity an officer may still approve */}
            {!isExternal && (
              <NoShowBufferField register={register} errors={errors} watch={watch} setValue={setValue} />
            )}

            {/* Close Registration toggle — manual hard stop, independent of capacity */}
            {!isExternal && (
              <div className="flex items-center gap-3 bg-slate-50 rounded-xl border border-slate-200 p-4">
                <input
                  {...register('registration_closed')}
                  type="checkbox"
                  id="registration_closed"
                  className="w-4 h-4 accent-blue rounded"
                />
                <div>
                  <label
                    htmlFor="registration_closed"
                    className="text-md3-body-md font-semibold text-slate-900 cursor-pointer"
                  >
                    Close Registration
                  </label>
                  <p className="text-md3-label-md text-slate-400 mt-0.5">
                    Manually stop new registrations immediately, regardless of remaining capacity.
                  </p>
                </div>
              </div>
            )}
          </div>
        </motion.div>

        {/* ── ENGAGEMENT — hidden for external events ── */}
        {!isExternal && (
          <motion.div variants={fadeUp}>
            <SectionHeader title="Engagement" />
            <div className="space-y-4">
              <div {...fieldWrapperProps('points_value', !!errors.points_value)}>
                <label className={labelClass}>Attendance XP <span className="text-red normal-case">*</span></label>
                <input
                  {...register('points_value')}
                  type="number"
                  className={inputClass}
                  min={1}
                  max={XP_CAP}
                  step={1}
                />
                {errors.points_value && (
                  <p className="text-md3-label-md text-red mt-1">{errors.points_value.message}</p>
                )}
                <p className="text-md3-label-md text-slate-400 mt-1">
                  Auto-set based on category — Tech Talk/Social/Networking = 5 pts, Code Camp = 50 pts, Workshop/Brown Bag/Hackathon = 150 pts.
                </p>
              </div>

              {/* Volunteer XP — temporarily disabled. Default value (500) still submitted via form defaultValues. */}
              {/* <div>
                <label className={labelClass}>Volunteer XP</label>
                <input
                  {...register('volunteer_points')}
                  type="number"
                  className={inputClass}
                  min={0}
                  max={1000}
                  step={1}
                />
                {errors.volunteer_points && (
                  <p className="text-md3-label-md text-red mt-1">{errors.volunteer_points.message}</p>
                )}
                <p className="text-md3-label-md text-slate-400 mt-1">
                  XP awarded on top of attendance XP for members who volunteer at this event. Default: 500 pts.
                </p>
              </div> */}
            </div>
          </motion.div>
        )}

        {/* ── REGISTRATION QUESTIONS ── */}
        <motion.div variants={fadeUp}>
          <SectionHeader title="Registration Questions" />
          <p className="text-md3-label-md text-slate-400 mb-3">
            Add custom fields to collect extra information from registrants.
          </p>
          <CustomFieldsBuilder
            customFields={customFields}
            setCustomFields={setCustomFields}
          />
        </motion.div>

        {/* Validation summary — live count, disappears once every field is fixed */}
        {errorCount > 0 && (
          <motion.p
            variants={fadeUp}
            role="alert"
            className="text-md3-label-md text-red bg-red/5 border border-red/20 rounded-xl px-3 py-2"
          >
            {errorSummary(errorCount)}
          </motion.p>
        )}

        {/* Submit error */}
        {submitError && (
          <motion.p
            variants={fadeUp}
            className="text-md3-label-md text-red bg-red/5 border border-red/20 rounded-xl px-3 py-2"
          >
            {submitError}
          </motion.p>
        )}

        {/* Stall recovery: shown when the tab was backgrounded mid-submit and the
            browser timer throttling caused fetchWithTimeout's abort to fire late */}
        {submitStalled && (
          <motion.div
            variants={fadeUp}
            className="p-4 bg-amber-50 border border-amber-200 rounded-xl"
          >
            <p className="text-md3-body-sm font-semibold text-amber-900">Taking longer than expected</p>
            <p className="text-md3-label-md text-amber-700 mt-1">
              Your form data is saved. Reload the page and try again — nothing will be lost.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-2 text-md3-label-md font-semibold text-blue underline-offset-2 underline"
            >
              Reload page →
            </button>
          </motion.div>
        )}

        {/* Actions */}
        <motion.div variants={fadeUp} className="flex gap-3 pt-2">
          <button
            type="button"
            onClick={() => navigate(-1)}
            className="flex-1 py-3 border border-slate-200 text-slate-700 text-md3-body-md font-semibold rounded-xl hover:bg-slate-50 transition-colors"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={isSubmitting}
            className="flex-1 py-3 bg-blue text-white text-md3-body-md font-bold rounded-xl hover:bg-blue-dark transition-colors disabled:opacity-60"
          >
            {isSubmitting
              ? submitStalled ? 'Connection lost…' : 'Creating…'
              : 'Create Event'}
          </button>
        </motion.div>
      </motion.form>
    </div>
  )
}
