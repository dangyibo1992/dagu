import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Pencil, Plus, X } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { DAG_NAME_MAX_LEN, validateDAGName } from '../lib/dag-validation';
import { I18nText } from '@/i18n/I18nText';
import { I18nProps } from '@/i18n/I18nProps';
import { useI18n } from '@/i18n/I18nProvider';

export interface DAGNameInputModalProps {
  children?: React.ReactNode;
  submitDisabled?: boolean;
  /** Whether the modal is open */
  isOpen: boolean;
  /** Function to close the modal */
  onClose: () => void;
  /** Function called when form is submitted with valid name */
  onSubmit: (name: string) => void;
  /** Mode determines the UI text and behavior */
  mode: 'create' | 'rename';
  /** Initial value for the input (used in rename mode) */
  initialValue?: string;
  /** Loading state */
  isLoading?: boolean;
  /** Error from the parent component (e.g., server errors) */
  externalError?: string | null;
}

/**
 * Reusable modal for DAG name input with validation
 * Supports both create and rename modes
 */
export function DAGNameInputModal({
  isOpen,
  children,
  submitDisabled = false,
  onClose,
  onSubmit,
  mode,
  initialValue = '',
  isLoading = false,
  externalError = null,
}: DAGNameInputModalProps) {
  const { ts } = useI18n();
  const [name, setName] = useState(initialValue);
  const [validationError, setValidationError] = useState<string | null>(null);

  // Update name when initialValue changes (for rename mode)
  useEffect(() => {
    setName(initialValue);
  }, [initialValue]);

  // Clear errors when modal opens/closes
  useEffect(() => {
    if (isOpen) {
      setValidationError(null);
    } else {
      setName(initialValue);
      setValidationError(null);
    }
  }, [isOpen, initialValue]);

  const handleNameChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const newName = e.target.value;
      setName(newName);

      // Clear errors when user types
      if (validationError) {
        setValidationError(null);
      }
    },
    [validationError]
  );

  const handleSubmit = useCallback(
    (e: React.FormEvent) => {
      e.preventDefault();
      if (isLoading || submitDisabled) return;

      const validation = validateDAGName(name);
      if (!validation.isValid) {
        setValidationError(validation.error || 'Invalid DAG name');
        return;
      }

      onSubmit(name.trim());
    },
    [name, onSubmit, isLoading, submitDisabled]
  );

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    },
    [onClose]
  );

  // Get modal content based on mode
  const getModalContent = () => {
    switch (mode) {
      case 'create':
        return {
          title: 'Create workflow',
          description:
            'Enter a name for your new workflow. Only letters, numbers, underscores, dots, and hyphens are allowed.',
          submitText: 'Create',
          loadingText: 'Creating...',
          placeholder: 'my_new_dag',
        };
      case 'rename':
        return {
          title: 'Rename workflow',
          description:
            'Enter a new name for your workflow. Only letters, numbers, underscores, dots, and hyphens are allowed.',
          submitText: 'Rename',
          loadingText: 'Renaming...',
          placeholder: 'my_renamed_dag',
        };
      default:
        throw new Error(`Unsupported mode: ${mode}`);
    }
  };

  const modalContent = getModalContent();
  const currentError =
    externalError ||
    (validationError && ts(validationError, { max: DAG_NAME_MAX_LEN }));

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        className={children ? 'sm:max-w-lg' : 'sm:max-w-[425px]'}
        onKeyDown={handleKeyDown}
      >
        <form onSubmit={handleSubmit}>
          <DialogHeader>
            <DialogTitle>
              <I18nText text={modalContent.title} />
            </DialogTitle>
            <DialogDescription>
              <I18nText text={modalContent.description} />
            </DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-1 gap-4 py-4">
            <div className="grid gap-1.5 sm:grid-cols-4 sm:items-center sm:gap-4">
              <Label htmlFor="dag-name" className="sm:text-right">
                <I18nText text={'Workflow name'} />
              </Label>
              <I18nProps>
                <Input
                  id="dag-name"
                  value={name}
                  onChange={handleNameChange}
                  className="sm:col-span-3"
                  placeholder={modalContent.placeholder}
                  autoFocus
                  disabled={isLoading}
                />
              </I18nProps>
            </div>
            {children}
            {currentError && (
              <div className="text-destructive text-sm px-4">
                {currentError}
              </div>
            )}
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="ghost"
              onClick={onClose}
              disabled={isLoading}
            >
              <X className="h-4 w-4" />
              <I18nText text={'Cancel'} />
            </Button>
            <Button
              type="submit"
              variant="primary"
              disabled={isLoading || submitDisabled}
            >
              {mode === 'create' ? (
                <Plus className="h-4 w-4" />
              ) : (
                <Pencil className="h-4 w-4" />
              )}
              <I18nText
                text={
                  isLoading ? modalContent.loadingText : modalContent.submitText
                }
              />
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
