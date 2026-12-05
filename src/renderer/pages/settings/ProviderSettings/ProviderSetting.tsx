import { lazy, Suspense, useCallback, useState } from 'react'
import { useTranslation } from 'react-i18next'
import useSWR from 'swr'

import { Button, ScrollArea } from '@cherrystudio/ui'
import { useProvider } from '@renderer/hooks/useProvider'
import { useTheme } from '@renderer/hooks/useTheme'
import { ipcApi } from '@renderer/ipc'
import { toast } from '@renderer/services/toast'
import { cn } from '@renderer/utils/style'
import { isLoginBasedProvider } from '@shared/utils/provider'

import ProviderHeader from './components/ProviderHeader'
import AuthenticationSection from './ConnectionSettings/AuthenticationSection'
import type { ProviderApiSetupInitialStep } from './ConnectionSettings/ProviderApiSetupDialog'
import { ApiKeyProvider } from './hooks/providerSetting/useAuthenticationApiKey'
import { useProviderApiKey } from './hooks/providerSetting/useProviderApiKey'
import { useCoworkManagedProvider } from './hooks/useCoworkManagedProvider'
import { ModelList, ModelListHealthProvider } from './ModelList'
import { providerDetailColumnClasses, ProviderSettingsContainer } from './primitives/ProviderSettingsPrimitives'

const ProviderApiSetupDialog = lazy(() => import('./ConnectionSettings/ProviderApiSetupDialog'))

interface ProviderSettingProps {
  providerId: string
  initialApiSetupStep?: ProviderApiSetupInitialStep
  onApiSetupClosed?: () => void
}

function ProviderSettingSections({
  providerId,
  isLoginBased,
  initialApiSetupStep,
  onApiSetupClosed
}: {
  providerId: string
  isLoginBased: boolean
  initialApiSetupStep?: ProviderApiSetupInitialStep
  onApiSetupClosed?: () => void
}) {
  const [scrollElement, setScrollElement] = useState<HTMLDivElement | null>(null)
  const readOnly = useCoworkManagedProvider(providerId)
  const { t } = useTranslation()
  const { data: setupStatus, mutate: refreshSetupStatus } = useSWR(
    readOnly ? 'enterprise.personal.model_setup_status' : null,
    () => ipcApi.request('enterprise.personal.model_setup_status'),
    { refreshInterval: (status) => (status === 'not_synced' ? 1000 : 0), shouldRetryOnError: false }
  )
  const [retrying, setRetrying] = useState(false)
  const retrySync = async () => {
    setRetrying(true)
    try {
      await ipcApi.request('enterprise.personal.sync_models')
    } catch {
      toast.error(t('settings.models.manage.sync_pull_failed'))
    } finally {
      setRetrying(false)
      void refreshSetupStatus()
    }
  }
  const noKeys = readOnly && setupStatus === 'no_keys'
  const [modelPullGuideVersion, setModelPullGuideVersion] = useState(0)
  const [apiSetupStep, setApiSetupStep] = useState<ProviderApiSetupInitialStep | null>(initialApiSetupStep ?? null)
  const requestModelPullGuide = useCallback(() => {
    setModelPullGuideVersion((version) => version + 1)
  }, [])
  const openApiSetup = useCallback((initialStep: ProviderApiSetupInitialStep) => setApiSetupStep(initialStep), [])
  const closeApiSetup = useCallback(() => {
    setApiSetupStep(null)
    onApiSetupClosed?.()
  }, [onApiSetupClosed])

  return (
    <>
      <ScrollArea
        className="min-h-0 flex-1"
        viewportProps={{ ref: setScrollElement, className: providerDetailColumnClasses.scrollViewport }}>
        <div className={cn(providerDetailColumnClasses.sectionStack, isLoginBased && 'gap-3')}>
          {readOnly && (noKeys || setupStatus === 'sync_failed') && (
            <section className="space-y-3 rounded-lg border p-4">
              <p role="status" className="text-sm">
                {t(noKeys ? 'settings.provider.xuelang.no_api_key' : 'settings.models.manage.sync_pull_failed')}
              </p>
              <div className="flex flex-wrap gap-2">
                {noKeys && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      void ipcApi
                        .request('enterprise.personal.open_model_portal')
                        .catch(() => toast.error(t('settings.provider.xuelang.portal_failed')))
                    }>
                    {t('settings.provider.xuelang.open_portal')}
                  </Button>
                )}
                <Button variant="outline" size="sm" loading={retrying} onClick={() => void retrySync()}>
                  {t('settings.models.toolbar.pull_short')}
                </Button>
              </div>
            </section>
          )}
          {!noKeys && (
            <>
              <AuthenticationSection
                providerId={providerId}
                onRequestModelPullGuide={requestModelPullGuide}
                onOpenApiSetup={() => openApiSetup('api-key')}
                onContinueApiSetup={() => openApiSetup('models')}
              />
              <div className="flex shrink-0 flex-col">
                <ModelList
                  scrollElement={scrollElement}
                  providerId={providerId}
                  modelPullGuideVersion={modelPullGuideVersion}
                  onContinueApiSetup={() => openApiSetup('models')}
                />
              </div>
            </>
          )}
        </div>
      </ScrollArea>
      {apiSetupStep && !readOnly ? (
        <Suspense fallback={null}>
          <ProviderApiSetupDialog providerId={providerId} initialStep={apiSetupStep} onClose={closeApiSetup} />
        </Suspense>
      ) : null}
    </>
  )
}

function ProviderSettingContent({
  providerId,
  isLoginBased,
  initialApiSetupStep,
  onApiSetupClosed
}: {
  providerId: string
  isLoginBased: boolean
  initialApiSetupStep?: ProviderApiSetupInitialStep
  onApiSetupClosed?: () => void
}) {
  const apiKey = useProviderApiKey(providerId)

  return (
    <ApiKeyProvider value={apiKey}>
      <ModelListHealthProvider providerId={providerId}>
        <ProviderSettingSections
          providerId={providerId}
          isLoginBased={isLoginBased}
          initialApiSetupStep={initialApiSetupStep}
          onApiSetupClosed={onApiSetupClosed}
        />
      </ModelListHealthProvider>
    </ApiKeyProvider>
  )
}

export default function ProviderSetting({ providerId, initialApiSetupStep, onApiSetupClosed }: ProviderSettingProps) {
  const { provider } = useProvider(providerId)
  const { theme } = useTheme()

  if (!provider) {
    return null
  }

  return (
    <ProviderSettingsContainer theme={theme}>
      <div className="flex h-full min-h-0 w-full flex-col">
        <div data-testid="provider-detail-shell" className="flex min-h-0 flex-1 flex-col overflow-hidden">
          <div className={providerDetailColumnClasses.headerPad}>
            <div className={providerDetailColumnClasses.headerContentMaxWidth}>
              <ProviderHeader providerId={providerId} />
            </div>
          </div>
          <ProviderSettingContent
            providerId={providerId}
            isLoginBased={isLoginBasedProvider(provider)}
            initialApiSetupStep={initialApiSetupStep}
            onApiSetupClosed={onApiSetupClosed}
          />
        </div>
      </div>
    </ProviderSettingsContainer>
  )
}
