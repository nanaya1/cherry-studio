/**
 * v1 download offer.
 *
 * Opens when the user chooses "Continue using V1" from the failure page's More options.
 * Dismissing leaves the failure screen untouched.
 */

import type { FC } from 'react'
import { useTranslation } from 'react-i18next'

import {
  Button,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@cherrystudio/ui'

interface Props {
  open: boolean
  onOpenChange: (open: boolean) => void
}

export const V1DownloadDialog: FC<Props> = ({ open, onOpenChange }) => {
  const { t } = useTranslation()

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="sm">
        <DialogHeader>
          <DialogTitle>{t('migration.error.v1_fallback.title')}</DialogTitle>
          <DialogDescription>{t('migration.error.v1_fallback.description')}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <DialogClose asChild>
            <Button variant="outline">{t('migration.error.v1_fallback.dismiss')}</Button>
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
