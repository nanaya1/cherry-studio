// import { useEffect, useState, type ComponentProps } from 'react'
import { useCallback, useEffect, useRef, useState, type ComponentProps } from 'react'
import { useTranslation } from 'react-i18next'

import { loggerService } from '@logger'
import { ipcApi } from '@renderer/ipc'
import { toast } from '@renderer/services/toast'

import AgentComposerSlot from '../agents/AgentComposerSlot'
import { publishIndustrialVideoStop } from './industrialVideoProgressStore'
import { useIndustrialVideoProduction } from './useIndustrialVideoProduction'

const logger = loggerService.withContext('IndustrialVideoAgentComposerSlot')

export default function IndustrialVideoAgentComposerSlot(props: ComponentProps<typeof AgentComposerSlot>) {
  const { t } = useTranslation()
  const { sessionId } = props
  const { record, job, error, refresh } = useIndustrialVideoProduction(sessionId)
  const [ready, setReady] = useState(false)
  const stoppingSession = useRef<string | null>(null)
  const [stopState, setStopState] = useState<{ sessionId: string; stopping: boolean; failed: boolean } | null>(null)
  const taskStopping = stopState?.sessionId === props.sessionId && stopState.stopping
  const stopFailed = stopState?.sessionId === props.sessionId && stopState.failed
  const stoppedEpoch = useRef<number | null>(null)
  const [stopAcknowledged, setStopAcknowledged] = useState<string | null>(null)
  const stopped =
    (stopAcknowledged === props.sessionId &&
      (record?.control?.epoch === undefined || stoppedEpoch.current === record.control.epoch)) ||
    Boolean(record?.control?.stopRequested)
  const verifiedStopped = record?.control?.phase === 'stopped'
  const pendingVerification =
    Boolean(record?.unknownSubmissions.length) || record?.control?.phase === 'reconcile_required'
  const activeProduction =
    !verifiedStopped &&
    (['parsing', 'generating', 'assembling'].includes(record?.state ?? '') ||
      (record?.state === 'planning' && record.control?.phase !== 'idle'))
  const taskBusy =
    (!verifiedStopped && props.isStreaming) ||
    taskStopping ||
    stopFailed ||
    pendingVerification ||
    activeProduction ||
    (!verifiedStopped && ['queued', 'running'].includes(String(job?.status ?? ''))) ||
    // ['active', 'stopping', 'reconcile_required'].includes(record?.control?.phase ?? '') ||
    // (record?.control?.phase === 'active' && !['done', 'failed'].includes(record.state)) ||
    (record?.control?.phase === 'active' && !['done', 'failed', 'blocked', 'canceled'].includes(record.state)) ||
    record?.control?.phase === 'stopping' ||
    Boolean(record?.control?.stopRequested && record.control.phase !== 'stopped')
  const backgroundProduction =
    !props.isStreaming &&
    (['generating', 'assembling'].includes(record?.state ?? '') ||
      ['queued', 'running'].includes(String(job?.status ?? '')))
  const lastRound = record?.rounds?.at(-1)
  const canRecheckScript =
    ready &&
    !error &&
    !props.isStreaming &&
    !taskStopping &&
    !stopFailed &&
    !stopped &&
    !backgroundProduction &&
    record?.sessionId === sessionId &&
    !!record.run &&
    !record.jobId &&
    (record.state === 'planning' || record.state === 'idle') &&
    ((record.unknownSubmissions.length === 1 && record.unknownSubmissions[0].operation === 'full_script_task_submit') ||
      (record.unknownSubmissions.length === 0 &&
        record.control?.phase === 'active' &&
        lastRound?.operation === 'full_script_task_submit' &&
        lastRound.outcome === 'ok'))
  const recheckBeforeSend = useCallback(async () => {
    const { outcome } = await ipcApi.request('industrial_video.recheck_full_script', { sessionId })
    await refresh()
    if (outcome === 'not_saved') return true
    if (outcome === 'saved') toast.info(t('common.saved'))
    else toast.warning(t('industrial_video.task.pending'))
    return false
  }, [refresh, sessionId, t])
  const { sessionId: stopSessionId, stop: stopAgent } = props
  const stop = useCallback(async () => {
    const sessionId = stopSessionId
    if (stoppingSession.current === sessionId) return
    stoppingSession.current = sessionId
    setStopState({ sessionId, stopping: true, failed: false })
    let failed = false
    try {
      // await ipcApi.request('industrial_video.stop', { sessionId })
      const control = await ipcApi.request('industrial_video.stop', { sessionId })
      stoppedEpoch.current = control.epoch
      setStopAcknowledged(sessionId)
      await stopAgent()
    } catch (cause) {
      failed = true
      logger.error('停止工业视频任务失败', { sessionId, error: cause })
    } finally {
      try {
        await refresh()
      } catch (cause) {
        failed = true
        logger.error('刷新工业视频停止状态失败', { sessionId, error: cause })
      }
      if (stoppingSession.current === sessionId) {
        stoppingSession.current = null
        setStopState({ sessionId, stopping: false, failed })
      }
    }
  }, [stopSessionId, stopAgent, refresh])
  useEffect(() => {
    publishIndustrialVideoStop(
      props.sessionId,
      backgroundProduction && !stopped ? { stop, stopping: taskStopping } : null
    )
    return () => publishIndustrialVideoStop(props.sessionId, null)
  }, [props.sessionId, backgroundProduction, stopped, stop, taskStopping])
  useEffect(() => {
    let active = true
    let timer: ReturnType<typeof setTimeout>
    const poll = async () => {
      await refresh()
      if (!active) return
      setReady(true)
      timer = setTimeout(() => void poll(), 3000)
    }
    void poll()
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [refresh])
  const blocked =
    !ready ||
    Boolean(error) ||
    pendingVerification ||
    activeProduction ||
    (!verifiedStopped && ['queued', 'running'].includes(String(job?.status ?? '')))
  // MEA:composer-waiting 具体阻止原因透传，不再把查询失败/结果核实/后台制作都叫“资源准备中”。
  const blockedReasonOverride =
    !ready || Boolean(error)
      ? t('agent.composer.send_blocked.resource_query_failed', { defaultValue: t('common.loading') })
      : stopped && taskBusy && !stopFailed
        ? t('agent.composer.send_blocked.result_verifying', { defaultValue: t('industrial_video.task.pending') })
        : pendingVerification && !canRecheckScript
          ? t('industrial_video.task.pending')
          : backgroundProduction
            ? t('agent.composer.send_blocked.background_producing', {
                defaultValue: t(
                  record?.state === 'assembling'
                    ? 'industrial_video.generation.assembling'
                    : 'industrial_video.generation.generating_shots'
                )
              })
            : undefined
  return (
    // <AgentComposerSlot {...props} attachmentOnly sendDisabled={props.sendDisabled || props.isStreaming || blocked} />
    <div>
      {/* 查询异常提示移至成片进度，不在输入框展示。
      {error && (
        <p role="alert" className="px-3 text-xs text-muted-foreground">
          状态暂时获取失败，正在重试；不代表生成失败。
        </p>
      )}
      */}
      {stopped && taskBusy && !taskStopping && !stopFailed && (
        <p role="status" className="px-3 text-xs text-muted-foreground">
          任务已请求停止，正在核实服务端状态，暂不可发送。
        </p>
      )}
      {/* 停止制作操作已移至现有成片进度区域。
      {backgroundProduction && !stopped && (
        <Button variant="ghost" size="sm" disabled={taskStopping} onClick={() => void stop()}>
          {taskStopping ? '正在停止制作' : '停止制作'}
        </Button>
      )}
      */}
      <AgentComposerSlot
        {...props}
        attachmentOnly
        // taskBusy={taskStopping || stopFailed || (!stopped && taskBusy)}
        taskBusy={!canRecheckScript && !backgroundProduction && (taskStopping || stopFailed || (!stopped && taskBusy))}
        // taskStopping={taskStopping}
        taskStopping={!backgroundProduction && taskStopping}
        blockedReasonOverride={blockedReasonOverride}
        isStreaming={!stopped && props.isStreaming}
        stop={stop}
        beforeSendDraft={canRecheckScript ? recheckBeforeSend : undefined}
        sendDisabled={props.sendDisabled || (!canRecheckScript && (taskBusy || blocked))}
      />
    </div>
  )
}
