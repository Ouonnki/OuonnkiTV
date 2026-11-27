import { createContext, useContext, useId, type ComponentProps, type ReactNode } from 'react'
import { Input } from '@/shared/components/ui/input'
import { Switch } from '@/shared/components/ui/switch'
import { SelectTrigger } from '@/shared/components/ui/select'
import { cn } from '@/shared/lib'

interface SettingsPageShellProps {
  title: string
  description?: string
  action?: ReactNode
  children: ReactNode
}

interface SettingsSectionProps {
  title: string
  description?: string
  icon?: ReactNode
  action?: ReactNode
  children: ReactNode
  className?: string
  id?: string
}

interface SettingsItemProps {
  title: string
  description?: ReactNode
  control?: ReactNode
  children?: ReactNode
  className?: string
}

const SettingsControlContext = createContext<{ id?: string; 'aria-describedby'?: string }>({})

export function SettingsInput(props: ComponentProps<typeof Input>) {
  const field = useContext(SettingsControlContext)
  return <Input {...props} {...field} />
}

export function SettingsSwitch(props: ComponentProps<typeof Switch>) {
  const field = useContext(SettingsControlContext)
  return <Switch {...props} {...field} />
}

export function SettingsSelectTrigger(props: ComponentProps<typeof SelectTrigger>) {
  const field = useContext(SettingsControlContext)
  return <SelectTrigger {...props} {...field} />
}

export function SettingsPageShell({
  title,
  description,
  action,
  children,
}: SettingsPageShellProps) {
  return (
    <div>
      <header className="mb-6 flex flex-wrap items-end justify-between gap-x-4 gap-y-3 lg:mb-7">
        <div className="min-w-0 space-y-1.5">
          <h2 className="settings-display text-[2rem] leading-tight font-semibold tracking-tight lg:text-4xl">
            {title}
          </h2>
          {description ? (
            <p className="text-muted-foreground max-w-[64ch] text-sm leading-relaxed">
              {description}
            </p>
          ) : null}
        </div>
        {action ? <div className="flex flex-wrap items-center gap-2">{action}</div> : null}
      </header>
      <div className="space-y-7">{children}</div>
    </div>
  )
}

export function SettingsSection({
  title,
  description,
  icon,
  action,
  children,
  className,
  id,
}: SettingsSectionProps) {
  const headingId = useId()

  return (
    <section
      id={id}
      aria-labelledby={headingId}
      className={cn('scroll-mt-20 space-y-3', className)}
    >
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="min-w-0 space-y-1">
          <div className="flex min-w-0 items-center gap-2">
            {icon ? (
              <span
                aria-hidden="true"
                className="text-muted-foreground flex shrink-0 items-center [&>svg]:size-4"
              >
                {icon}
              </span>
            ) : null}
            <h3 id={headingId} className="text-base leading-tight font-semibold sm:text-lg">
              {title}
            </h3>
          </div>
          {description ? (
            <p className="text-muted-foreground max-w-[60ch] text-xs leading-5">{description}</p>
          ) : null}
        </div>
        {action ? <div className="flex flex-wrap items-center gap-2">{action}</div> : null}
      </div>
      <div className="settings-section-body divide-border min-w-0 divide-y">{children}</div>
    </section>
  )
}

export function SettingsItem({
  title,
  description,
  control,
  children,
  className,
}: SettingsItemProps) {
  const id = useId()
  const descriptionId = description ? `${id}-description` : undefined

  return (
    <SettingsControlContext.Provider value={{ id, 'aria-describedby': descriptionId }}>
      <div
        data-settings-item
        className={cn(
          'flex min-h-14 flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3',
          className,
        )}
      >
        <div className="min-w-0 flex-1 basis-32 space-y-1">
          <label htmlFor={id} className="text-sm leading-5 font-medium">
            {title}
          </label>
          {description ? (
            <p id={descriptionId} className="text-muted-foreground text-xs leading-5">
              {description}
            </p>
          ) : null}
        </div>
        {control ? <div className="max-w-full shrink-0">{control}</div> : null}
        {children}
      </div>
    </SettingsControlContext.Provider>
  )
}
