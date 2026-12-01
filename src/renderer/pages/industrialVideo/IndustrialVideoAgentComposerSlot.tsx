// import { useEffect, useState, type ComponentProps } from 'react'
import { useCallback, useEffect, useRef, useState, type ComponentProps } from 'react'
import { useTranslation } from 'react-i18next'

import { Button } from '@cherrystudio/ui'
import { loggerService } from '@logger'
import { ipcApi } from '@renderer/ipc'

import AgentComposerSlot from '../agents/AgentComposerSlot'
import { publishIndustrialVideoStop } from './industrialVideoProgressStore'
import { useIndustrialVideoProduction } from './useIndustrialVideoProduction'

const logger = loggerService.withContext('IndustrialVideoAgentComposerSlot')

export default function IndustrialVideoAgentComposerSlot(props: ComponentProps<typeof AgentComposerSlot>) {
  const { t } = useTranslation()
  const { record, job, error, refresh } = useIndustrialVideoProduction(props.sessionId)
  const [ready, setReady] = useState(false)
  const [rechecking, setRechecking] = useState(false)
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
  const lastRound = record?.rounds?.at(-1)
  const recheckAvailable =
    !props.isStreaming &&
    !record?.control?.stopRequested &&
    (record?.unknownSubmissions.some((round) => round.operation === 'full_script_task_submit') ||
      (record?.state === 'planning' &&
        record.control?.phase === 'active' &&
        lastRound?.operation === 'full_script_task_submit' &&
        lastRound.outcome === 'ok'))
  const recheckFullScript = async () => {
    setRechecking(true)
    try {
      await ipcApi.request('industrial_video.recheck_full_script', { sessionId: props.sessionId })
    } catch (cause) {
      logger.error('核实全文保存结果失败', { sessionId: props.sessionId, error: cause })
    } finally {
      await refresh()
      setRechecking(false)
    }
  }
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
        : pendingVerification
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
      {recheckAvailable && (
        <div className="flex items-center gap-2 px-3 text-xs text-muted-foreground">
          <p role="status">{t('industrial_video.task.pending')}</p>
          <Button
            className="pointer-events-auto"
            variant="ghost"
            size="sm"
            disabled={rechecking}
            onClick={() => void recheckFullScript()}>
            {t('industrial_video.task.refresh')}
          </Button>
        </div>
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
        taskBusy={!backgroundProduction && (taskStopping || stopFailed || (!stopped && taskBusy))}
        // taskStopping={taskStopping}
        taskStopping={!backgroundProduction && taskStopping}
        blockedReasonOverride={blockedReasonOverride}
        isStreaming={!stopped && props.isStreaming}
        stop={stop}
        sendDisabled={props.sendDisabled || taskBusy || blocked}
      />
    </div>
  )
}
