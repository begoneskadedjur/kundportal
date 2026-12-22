// src/components/ui/Modal.tsx - Förbättrad modal base komponent
import React, { useEffect, useRef } from 'react'
import { X } from 'lucide-react'
import Button from './Button'
import Portal from './Portal'

interface ModalProps {
  isOpen: boolean
  onClose: () => void
  title: string | React.ReactNode
  subtitle?: string
  size?: 'sm' | 'md' | 'lg' | 'xl' | 'full' | 'bred'
  children: React.ReactNode
  footer?: React.ReactNode
  preventClose?: boolean
  allowBackdropClose?: boolean // Tillåt stängning via bakgrundsklick även när preventClose=true
  zIndex?: number
  usePortal?: boolean
  headerActions?: React.ReactNode // Extra actions to show in header between title and close button
  className?: string
  /** Helskärm under sm (mobil): ingen marginal, inga rundade hörn, full höjd. */
  mobilHelskarm?: boolean
  /** Alltid full höjd, så att innehållet kan delas i halvor som rullar var för sig. */
  fastHojd?: boolean
}

export default function Modal({
  isOpen,
  onClose,
  title,
  subtitle,
  size = 'lg',
  children,
  footer,
  preventClose = false,
  allowBackdropClose = false,
  zIndex = 100,
  usePortal = false,
  headerActions,
  className,
  mobilHelskarm = false,
  fastHojd = false
}: ModalProps) {
  const modalRef = useRef<HTMLDivElement>(null)

  // Förhindra body scroll när modal är öppen
  useEffect(() => {
    if (isOpen) {
      document.body.style.overflow = 'hidden'
      // Focus på modal för accessibility
      modalRef.current?.focus()
    } else {
      document.body.style.overflow = 'unset'
    }

    return () => {
      document.body.style.overflow = 'unset'
    }
  }, [isOpen])

  // ESC key för att stänga modal
  useEffect(() => {
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !preventClose) {
        onClose()
      }
    }

    if (isOpen) {
      document.addEventListener('keydown', handleEsc)
    }

    return () => {
      document.removeEventListener('keydown', handleEsc)
    }
  }, [isOpen, onClose, preventClose])

  if (!isOpen) return null

  const sizeClasses = {
    sm: 'max-w-md',
    md: 'max-w-lg',
    lg: 'max-w-2xl',
    xl: 'max-w-4xl',
    full: 'max-w-6xl',
    bred: 'max-w-[1360px]'
  }

  const handleBackdropClick = (e: React.MouseEvent) => {
    if (e.target === e.currentTarget && (!preventClose || allowBackdropClose)) {
      onClose()
    }
  }

  const modalContent = (
    <div 
      className={`fixed inset-0 bg-black/70 backdrop-blur-sm flex items-center justify-center ${mobilHelskarm ? 'p-0 sm:p-4' : 'p-2 sm:p-4'}`}
      style={{ 
        zIndex: usePortal ? 9999 : zIndex,
        pointerEvents: 'auto' // Återställ pointer events för modalen
      }}
      onClick={handleBackdropClick}
      ref={modalRef}
      tabIndex={-1}
    >
      <div
        className={`
          w-full ${sizeClasses[size]}
          ${usePortal ? 'max-h-[90dvh]' : 'max-h-[95dvh]'}
          ${fastHojd ? 'h-[94dvh]' : ''}
          overflow-hidden flex flex-col
          bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl shadow-black/20
          animate-in zoom-in-95 duration-200
          ${mobilHelskarm ? 'max-sm:h-[100dvh] max-sm:max-h-[100dvh] max-sm:rounded-none max-sm:border-0' : ''}
        `}
        style={{
          // min() gör att modalen aldrig blir högre än den synliga ytan på
          // mobiler där webbläsarens adressfält krymper viewporten (dvh)
          minHeight: usePortal ? 'min(600px, 85dvh)' : 'auto'
        }}
        onClick={(e: React.MouseEvent) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-4 sm:px-5 py-3 border-b border-slate-700/50 flex-shrink-0">
          <div className="min-w-0 flex-1">
            <h2 className="text-lg sm:text-xl font-semibold text-white truncate">{title}</h2>
            {subtitle && (
              <p className="text-slate-400 mt-1 truncate">{subtitle}</p>
            )}
          </div>
          <div className="flex items-center gap-2 ml-4 flex-shrink-0">
            {headerActions}
            {!preventClose && (
              <Button variant="ghost" size="sm" onClick={onClose}>
                <X className="w-4 h-4" />
              </Button>
            )}
          </div>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto">
          {children}
        </div>

        {/* Footer */}
        {footer && (
          <div className="flex-shrink-0 border-t border-slate-700/50 bg-slate-900/80 backdrop-blur-xl">
            {footer}
          </div>
        )}
      </div>
    </div>
  );

  // Använd Portal om usePortal är true, annars rendera normalt
  if (usePortal) {
    return <Portal>{modalContent}</Portal>;
  }

  return modalContent;
}