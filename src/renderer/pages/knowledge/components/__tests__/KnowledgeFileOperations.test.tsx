import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import i18n from 'i18next'
import { beforeEach, expect, it, vi } from 'vitest'

import type { useKnowledgeFileOperations } from '../../hooks/useKnowledgeFileOperations'
import KnowledgeFileOperations from '../KnowledgeFileOperations'

vi.unmock('@cherrystudio/ui')
type Operations = ReturnType<typeof useKnowledgeFileOperations>
const state = (overrides: Partial<Operations> = {}): Operations => ({
  busy: false,
  blocked: false,
  confirmation: null,
  setConfirmation: vi.fn(),
  result: null,
  progress: {
    file: {
      fileId: 'file',
      taskId: 'task',
      status: 'succeeded',
      stage: 'ready',
      progress: 100,
      errorMessage: null,
      updateTime: null
    }
  },
  watched: { file: '日报格式.docx' },
  progressError: null,
  review: vi.fn(),
  dismiss: vi.fn(),
  reparseAction: vi.fn(),
  requestReparse: vi.fn(),
  confirmReparse: vi.fn(),
  deleteFiles: vi.fn(),
  ...overrides
})
beforeEach(async () => {
  await i18n.changeLanguage('en-us')
})

// 完成后只保留一条状态，不能同时显示已提交、就绪和100%，关闭也必须可用。
it('单文件完成状态合并结果，并可关闭', async () => {
  const operations = state({
    result: {
      operation: 'reparse',
      permissionLost: false,
      names: { file: '日报格式.docx' },
      files: [{ fileId: 'file', status: 'submitted', error: null }]
    }
  })
  const user = userEvent.setup()
  render(<KnowledgeFileOperations operations={operations} />)
  const region = screen.getByRole('region', { name: i18n.t('knowledge.org.files.results') })
  expect(within(region).getAllByText('日报格式.docx')).toHaveLength(1)
  expect(region).toHaveTextContent(i18n.t('knowledge.org.status.ready'))
  expect(region).not.toHaveTextContent('100%')
  expect(region).not.toHaveTextContent(i18n.t('knowledge.org.files.submitted'))
  await user.click(within(region).getByRole('button', { name: i18n.t('common.close') }))
  expect(operations.dismiss).toHaveBeenCalledOnce()
})

it('处理中显示真实进度且不能关闭，未确认操作保留核查入口', async () => {
  const operations = state({
    progress: {
      file: {
        fileId: 'file',
        taskId: 'task',
        status: 'parsing',
        stage: 'parsing',
        progress: 45,
        errorMessage: null,
        updateTime: null
      }
    }
  })
  const { rerender } = render(<KnowledgeFileOperations operations={operations} />)
  expect(screen.getByRole('status')).toHaveTextContent('45%')
  expect(screen.queryByRole('button', { name: i18n.t('common.close') })).not.toBeInTheDocument()
  rerender(<KnowledgeFileOperations operations={state({ blocked: true })} />)
  expect(screen.getByRole('alert')).toHaveTextContent(i18n.t('knowledge.org.files.review_required'))
  expect(screen.getByRole('button', { name: i18n.t('knowledge.org.refresh') })).toBeEnabled()
  expect(screen.queryByRole('button', { name: i18n.t('common.close') })).not.toBeInTheDocument()
})

it('多文件成功记录默认收起，展开后可查看每个文件', async () => {
  const operations = state({
    watched: { file: '日报格式.docx', second: '会议记录.pdf' },
    progress: {
      ...state().progress,
      second: {
        fileId: 'second',
        taskId: 'task2',
        status: 'succeeded',
        stage: 'ready',
        progress: 100,
        errorMessage: null,
        updateTime: null
      }
    }
  })
  const user = userEvent.setup()
  render(<KnowledgeFileOperations operations={operations} />)
  expect(screen.getByText('日报格式.docx')).not.toBeVisible()
  await user.click(screen.getByText(i18n.t('knowledge.org.files.results')))
  expect(screen.getByText('日报格式.docx')).toBeVisible()
  expect(screen.getByText('会议记录.pdf')).toBeVisible()
})
