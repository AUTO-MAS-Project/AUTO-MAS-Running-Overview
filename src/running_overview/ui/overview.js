var __AUTO_MAS_PLUGIN_MODULE__ = (function () {
  const { vue, antd, ui } = globalThis.__AUTO_MAS_HOST__
  const { defineComponent, h, ref, computed, watch, onMounted, onBeforeUnmount } = vue

  const pendingFrames = new Set()

  const OverviewCard = defineComponent({
    name: 'RunningOverviewCard',
    props: {
      panel: { type: Object, required: true },
      target: { type: Object, required: true },
      label: { type: String, required: true },
    },
    setup(props) {
      const articleRef = ref(null)
      const canvasRef = ref(null)
      const hasFrame = ref(false)
      const messageKey = ref('loading')
      let visible = false
      let reading = false
      let revision = 0
      let tick
      let observer

      function showEmpty(key) {
        messageKey.value = key
        hasFrame.value = false
      }

      async function read(current) {
        const key = props.target.key
        if (pendingFrames.has(key)) {
          tick = setTimeout(() => void read(current), 1000)
          return
        }
        pendingFrames.add(key)
        try {
          const frame = await props.panel.requestLocal('POST', '/frame', {
            key: props.target.key,
            sessionId: props.target.sessionId,
          })
          if (current !== revision) return
          if (frame.ok && frame.data?.jpeg) {
            const jpeg = Uint8Array.from(atob(frame.data.jpeg), c => c.charCodeAt(0))
            const image = await createImageBitmap(new Blob([jpeg], { type: 'image/jpeg' }))
            try {
              const canvas = canvasRef.value
              if (current !== revision || !canvas) return
              if (canvas.width !== image.width || canvas.height !== image.height) {
                canvas.width = image.width
                canvas.height = image.height
              }
              canvas.getContext('2d').drawImage(image, 0, 0)
              hasFrame.value = true
            } finally {
              image.close()
            }
          } else {
            showEmpty('unavailable')
          }
        } catch {
          if (current === revision) showEmpty('unavailable')
        } finally {
          pendingFrames.delete(key)
          if (current === revision) tick = setTimeout(() => void read(current), 1000)
        }
      }

      function sync() {
        const wanted = visible && !document.hidden && Boolean(props.target.preview)
        if (wanted === reading) return
        reading = wanted
        const current = ++revision
        clearTimeout(tick)
        showEmpty(props.target.preview ? 'loading' : 'unavailable')
        if (wanted) void read(current)
      }

      function onVisibilityChange() {
        sync()
      }

      watch(
        () => props.target.sessionId,
        () => {
          revision++
          clearTimeout(tick)
          reading = false
          showEmpty('loading')
          sync()
        }
      )

      watch(
        () => props.target.preview,
        preview => {
          if (!preview) showEmpty('unavailable')
          sync()
        }
      )

      onMounted(() => {
        observer = new IntersectionObserver(([entry]) => {
          visible = Boolean(entry?.isIntersecting)
          sync()
        })
        if (articleRef.value) observer.observe(articleRef.value)
        document.addEventListener('visibilitychange', onVisibilityChange)
        if (!props.target.preview) showEmpty('unavailable')
        sync()
      })

      onBeforeUnmount(() => {
        document.removeEventListener('visibilitychange', onVisibilityChange)
        observer?.disconnect()
        visible = false
        revision++
        clearTimeout(tick)
        reading = false
      })

      return () => {
        const t = key => props.panel.t('panel.' + key)
        return h('article', { ref: articleRef, class: 'ro-card' }, [
          h('header', { class: 'ro-card-header' }, [
            h('strong', { class: 'ro-card-title' }, props.label),
            h(
              ui.StatusChip,
              { tone: 'success', dot: true },
              { default: () => t('running') }
            ),
          ]),
          h('div', { class: 'ro-frame' }, [
            h('canvas', {
              ref: canvasRef,
              role: 'img',
              'aria-label': props.label,
              hidden: !hasFrame.value,
              class: 'ro-canvas',
            }),
            h(
              'span',
              { class: 'ro-placeholder', hidden: hasFrame.value },
              t(messageKey.value)
            ),
            h(
              'button',
              {
                type: 'button',
                class: 'ro-open-btn',
                hidden: !props.target.desktop,
                'aria-label': t('show'),
                onClick: () => {
                  props.panel.showDesktopSession?.()
                },
              },
              [h('span', { 'aria-hidden': 'true' }, '↗')]
            ),
          ]),
        ])
      }
    },
  })

  return defineComponent({
    name: 'RunningOverviewPanel',
    props: {
      panel: { type: Object, required: true },
    },
    setup(props) {
      const panel = props.panel
      const pickerRef = ref(null)
      const targets = ref([])
      const hidden = ref(new Set())
      const saving = ref(false)
      const warning = ref('')

      let connectedDesktop
      let ready = false
      let active = true
      let listRevision = 0
      let timer
      let offDesktop

      function text(key) {
        return panel.t('panel.' + key)
      }

      function targetLabel(target) {
        return target.desktop ? text('desktop') : target.installation + ' · ' + target.name
      }

      const selectedTargets = computed(() =>
        targets.value.filter(target => !hidden.value.has(target.key))
      )

      const statusMessage = computed(() => {
        const key =
          warning.value ||
          (selectedTargets.value.length ? '' : targets.value.length ? 'none' : 'empty')
        return key ? text(key) : ''
      })

      async function selectTarget(key, enabled) {
        if (saving.value) return
        saving.value = true
        const before = new Set(hidden.value)
        const next = new Set(hidden.value)
        if (enabled) next.delete(key)
        else next.add(key)
        hidden.value = next
        try {
          const saved = await panel.request('POST', '/preferences', { key, enabled })
          if (!saved.ok || !Array.isArray(saved.data)) throw new Error('save_failed')
          hidden.value = new Set(saved.data)
          warning.value = ''
        } catch {
          hidden.value = before
          warning.value = 'saveFailed'
        } finally {
          saving.value = false
        }
      }

      async function refresh() {
        const generation = ++listRevision
        clearTimeout(timer)
        if (!active || !ready) return
        if (document.hidden) {
          targets.value = []
          return
        }
        try {
          const response = await panel.requestLocal('GET', '/targets')
          if (!response.ok) throw new Error('targets_failed')
          const list = response.data
          if (generation !== listRevision || !active || !list) return
          targets.value = list.targets.filter(
            target =>
              !target.desktop ||
              connectedDesktop === undefined ||
              target.sessionId === connectedDesktop
          )
          warning.value = list.failed ? 'failed' : ''
        } catch (error) {
          if (generation !== listRevision || !active) return
          targets.value = []
          warning.value = error.message === 'local_tool_unavailable' ? 'unsupported' : 'failed'
        } finally {
          if (active && generation === listRevision) {
            timer = setTimeout(() => void refresh(), 5000)
          }
        }
      }

      function onPointerDown(event) {
        if (pickerRef.value && !pickerRef.value.contains(event.target)) {
          pickerRef.value.open = false
        }
      }

      function onKeyDown(event) {
        if (event.key === 'Escape' && pickerRef.value?.open) {
          pickerRef.value.open = false
          pickerRef.value.querySelector('summary')?.focus()
        }
      }

      function onVisibilityChange() {
        void refresh()
      }

      async function start() {
        if (!panel.requestLocal) {
          warning.value = 'unsupported'
          return
        }
        const prefs = await panel.request('GET', '/preferences')
        if (!prefs.ok || !Array.isArray(prefs.data)) throw new Error('prefs_failed')
        hidden.value = new Set(prefs.data)
        ready = true
        await refresh()
      }

      onMounted(() => {
        document.addEventListener('pointerdown', onPointerDown)
        document.addEventListener('keydown', onKeyDown)
        document.addEventListener('visibilitychange', onVisibilityChange)
        offDesktop = panel.onDesktopSessionChange?.(sessionId => {
          connectedDesktop = sessionId
          targets.value = targets.value.filter(target => !target.desktop)
          void refresh()
        })
        void start().catch(() => {
          warning.value = 'failed'
        })
      })

      onBeforeUnmount(() => {
        active = false
        clearTimeout(timer)
        document.removeEventListener('pointerdown', onPointerDown)
        document.removeEventListener('keydown', onKeyDown)
        document.removeEventListener('visibilitychange', onVisibilityChange)
        offDesktop?.()
      })

      return () =>
        h('div', { class: 'ro-overview-panel' }, [
          h(
            ui.SectionCard,
            { variant: 'plain', title: text('targets') },
            {
              actions: () =>
                targets.value.length > 0
                  ? h('details', { ref: pickerRef, class: 'ro-picker' }, [
                      h('summary', { class: 'ro-picker-summary' }, text('targets')),
                      h(
                        'fieldset',
                        { class: 'ro-picker-menu', disabled: saving.value },
                        targets.value.map(target =>
                          h('label', { key: target.key, class: 'ro-picker-option' }, [
                            h('input', {
                              type: 'checkbox',
                              checked: !hidden.value.has(target.key),
                              'data-key': target.key,
                              onChange: event => {
                                void selectTarget(target.key, event.target.checked)
                              },
                            }),
                            h('span', null, targetLabel(target)),
                          ])
                        )
                      ),
                    ])
                  : null,
              default: () => [
                statusMessage.value
                  ? h(antd.Alert, {
                      type: warning.value ? 'warning' : 'info',
                      showIcon: true,
                      message: statusMessage.value,
                      class: 'ro-status-alert',
                      role: 'status',
                    })
                  : null,
                h(
                  'section',
                  { class: 'ro-cards' },
                  selectedTargets.value.map(target =>
                    h(OverviewCard, {
                      key: target.key,
                      panel,
                      target,
                      label: targetLabel(target),
                    })
                  )
                ),
              ],
            }
          ),
        ])
    },
  })
})()
