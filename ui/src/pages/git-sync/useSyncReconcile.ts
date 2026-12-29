// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { useClient } from '@/hooks/api';
import { useErrorModal } from '@/components/ui/error-modal';
import { useSimpleToast } from '@/components/ui/simple-toast';
import { useI18n } from '@/i18n/I18nProvider';
import { getQueryErrorMessage } from '@/lib/queryErrors';
import { redactGitText } from './repository';
import { useState } from 'react';

interface UseSyncReconcileOptions {
  remoteNode: string;
  sourceId?: string;
  onSuccess: () => void;
}

export function useSyncReconcile({
  remoteNode,
  sourceId,
  onSuccess,
}: UseSyncReconcileOptions) {
  const client = useClient();
  const { ts } = useI18n();
  const reportError = (error: unknown) =>
    showError(
      redactGitText(getQueryErrorMessage(error, ts('The request failed.')))
    );
  const deleted = (count: number) =>
    showToast(
      ts(count === 1 ? 'Deleted {count} item' : 'Deleted {count} items', {
        count,
      })
    );
  const { showToast } = useSimpleToast();
  const { showError } = useErrorModal();

  const [isForgetting, setIsForgetting] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isMoving, setIsMoving] = useState(false);
  const [isCleaningUp, setIsCleaningUp] = useState(false);
  const [isDeletingMissing, setIsDeletingMissing] = useState(false);
  const [isDeletingBatch, setIsDeletingBatch] = useState(false);

  const handleForget = async (itemId: string) => {
    setIsForgetting(true);
    try {
      const response = await client.POST('/sync/items/{itemId}/forget', {
        params: { path: { itemId }, query: { remoteNode, sourceId } },
      });
      if (response.error) {
        reportError(response.error);
        return false;
      }
      showToast(ts('Stopped tracking {item}', { item: itemId }));
      onSuccess();
      return true;
    } catch (err) {
      reportError(err);
      return false;
    } finally {
      setIsForgetting(false);
    }
  };

  const handleDelete = async (itemId: string, force: boolean) => {
    setIsDeleting(true);
    try {
      const response = await client.POST('/sync/items/{itemId}/delete', {
        params: { path: { itemId }, query: { remoteNode, sourceId } },
        body: { message: `Delete ${itemId}`, force },
      });
      if (response.error) {
        reportError(response.error);
        return false;
      }
      showToast(ts('Deleted {item}', { item: itemId }));
      onSuccess();
      return true;
    } catch (err) {
      reportError(err);
      return false;
    } finally {
      setIsDeleting(false);
    }
  };

  const handleMove = async (
    itemId: string,
    newItemId: string,
    message: string,
    force: boolean
  ) => {
    setIsMoving(true);
    try {
      const response = await client.POST('/sync/items/{itemId}/move', {
        params: { path: { itemId }, query: { remoteNode, sourceId } },
        body: { newItemId, message, force },
      });
      if (response.error) {
        reportError(response.error);
        return false;
      }
      showToast(
        ts('Moved {item} to {target}', { item: itemId, target: newItemId })
      );
      onSuccess();
      return true;
    } catch (err) {
      reportError(err);
      return false;
    } finally {
      setIsMoving(false);
    }
  };

  const handleCleanup = async () => {
    setIsCleaningUp(true);
    try {
      const response = await client.POST('/sync/cleanup', {
        params: { query: { remoteNode, sourceId } },
      });
      if (response.error) {
        reportError(response.error);
        return false;
      }
      const count = response.data?.forgotten?.length || 0;
      showToast(ts('Missing files removed from tracking: {count}', { count }));
      onSuccess();
      return true;
    } catch (err) {
      reportError(err);
      return false;
    } finally {
      setIsCleaningUp(false);
    }
  };

  const handleDeleteMissing = async (message: string) => {
    setIsDeletingMissing(true);
    try {
      const response = await client.POST('/sync/delete-missing', {
        params: { query: { remoteNode, sourceId } },
        body: { message },
      });
      if (response.error) {
        reportError(response.error);
        return false;
      }
      const count = response.data?.deleted?.length || 0;
      deleted(count);
      onSuccess();
      return true;
    } catch (err) {
      reportError(err);
      return false;
    } finally {
      setIsDeletingMissing(false);
    }
  };

  const handleDeleteBatch = async (
    itemIds: string[],
    message: string,
    force: boolean
  ) => {
    setIsDeletingBatch(true);
    try {
      const response = await client.POST('/sync/delete-batch', {
        params: { query: { remoteNode, sourceId } },
        body: { itemIds, message, force },
      });
      if (response.error) {
        reportError(response.error);
        return false;
      }
      const count = response.data?.deleted?.length || 0;
      deleted(count);
      onSuccess();
      return true;
    } catch (err) {
      reportError(err);
      return false;
    } finally {
      setIsDeletingBatch(false);
    }
  };

  return {
    isForgetting,
    isDeleting,
    isDeletingBatch,
    isMoving,
    isCleaningUp,
    isDeletingMissing,
    handleForget,
    handleDelete,
    handleDeleteBatch,
    handleMove,
    handleCleanup,
    handleDeleteMissing,
  };
}
