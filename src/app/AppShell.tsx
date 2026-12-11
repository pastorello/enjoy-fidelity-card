import {
  createContext,
  use,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type Ref,
  type RefObject,
} from 'react';
import { Link, useLocation, useNavigate, type LinkProps } from 'react-router';
import { Icon, type IconName } from '../shared/ui/Icon';
import styles from './AppShell.module.css';

type HeaderAction = { label: string; icon: IconName; to: string };

type AppShellProps = {
  children: ReactNode;
  /** Screen title in the header, with a back link; without it the header shows the logo. */
  title?: string;
  backTo?: string;
  /** The navigation state the back link carries (e.g. the home's search, kept out of the URL). */
  backState?: unknown;
  /**
   * "Indietro" goes back one step in the history (`navigate(-1)`), as the system back; `backTo`
   * only when the screen is the first of the history (opened from a link or a reload).
   */
  backInHistory?: boolean;
  /** Icon links at the right of the title (e.g. "Modifica cliente"); `label` names each. */
  headerAction?: HeaderAction | HeaderAction[] | undefined;
  /** Signed-in user: shows the account button. */
  account?: { name: string; to: string };
  /** Main actions of the screen, in the footer. */
  actions?: ReactNode;
  /** `raised`: the footer is a box on the raised surface, e.g. a form fixed at the bottom. */
  actionsTone?: 'raised' | undefined;
  /**
   * When the title does not fit in the header's two lines, repeat it in full as the first line of
   * the content (a customer's name, whose last words may tell namesakes apart).
   */
  repeatCutTitle?: boolean;
  /**
   * The h1, made focusable from script (tabIndex -1): where a screen puts the focus when the
   * control that had it goes away, e.g. "Riprova" replaced by the loading state.
   */
  headingRef?: Ref<HTMLHeadingElement> | undefined;
  /**
   * `narrow`: on a wide screen (desktop, tablet) the content and the footer stay in a centred
   * column instead of stretching edge to edge; on the phone nothing changes.
   */
  width?: 'narrow' | undefined;
};

/**
 * What every header below shows after its title, before the screen's action and the account
 * button: on the till tablet, the cashier (`RequireCashier`, SPEC-tablet-kiosk point 4). Nothing
 * elsewhere, so the phone's headers do not change.
 */
const HeaderExtraContext = createContext<ReactNode>(null);

/** Puts `content` in the header of every `AppShell` inside. */
export function AppShellHeaderExtra({
  content,
  children,
}: {
  content: ReactNode;
  children: ReactNode;
}) {
  return <HeaderExtraContext value={content}>{children}</HeaderExtraContext>;
}

/**
 * Whether `text`, shown in the element, overflows its clamped box. Measured again when the text
 * changes, on resize and once the fonts have loaded; `undefined` text is never cut.
 */
function useIsCut(ref: RefObject<HTMLElement | null>, text: string | undefined) {
  const [cut, setCut] = useState(false);
  useLayoutEffect(() => {
    let live = true;
    function measure() {
      const element = ref.current;
      if (live) {
        setCut(
          text !== undefined && element !== null && element.scrollHeight > element.clientHeight + 1,
        );
      }
    }
    measure();
    window.addEventListener('resize', measure);
    // The display font loads after the first paint and changes how many words fit.
    void document.fonts?.ready.then(measure);
    return () => {
      live = false;
      window.removeEventListener('resize', measure);
    };
  }, [ref, text]);
  return text !== undefined && cut;
}

/** Common screen frame from the wireframes: green header, content, footer actions. */
export function AppShell({
  children,
  title,
  backTo,
  backState,
  backInHistory = false,
  headerAction,
  account,
  actions,
  actionsTone,
  repeatCutTitle = false,
  headingRef,
  width,
}: AppShellProps) {
  const hasBack = title !== undefined && backTo !== undefined;
  const headerExtra = use(HeaderExtraContext);
  const titleRef = useRef<HTMLSpanElement>(null);
  const titleCut = useIsCut(titleRef, repeatCutTitle ? title : undefined);
  const location = useLocation();
  const navigate = useNavigate();
  // 'default' is the key of the first entry: there is nothing of the app's to go back to.
  const goBack: LinkProps['onClick'] =
    backInHistory && location.key !== 'default'
      ? (event) => {
          event.preventDefault();
          void navigate(-1);
        }
      : undefined;

  return (
    <div className={styles.shell} data-width={width}>
      <header className={[styles.header, hasBack ? styles.withBack : ''].join(' ')}>
        {hasBack && (
          <Link
            to={backTo}
            state={backState}
            onClick={goBack}
            className={styles.iconButton}
            aria-label="Indietro"
          >
            <Icon name="chevron-left" />
          </Link>
        )}
        <h1 ref={headingRef} tabIndex={headingRef ? -1 : undefined} className={styles.heading}>
          {title === undefined ? (
            <img
              className={styles.logo}
              src="/brand/enjoy-lettering-negative.webp"
              alt="Enjoy Card"
              width={86}
              height={28}
            />
          ) : (
            <span ref={titleRef} className={styles.title}>
              {title}
            </span>
          )}
        </h1>
        {headerExtra}
        {(Array.isArray(headerAction) ? headerAction : headerAction ? [headerAction] : []).map(
          (action) => (
            <Link
              key={action.to}
              to={action.to}
              className={styles.iconButton}
              aria-label={action.label}
            >
              <Icon name={action.icon} />
            </Link>
          ),
        )}
        {account && (
          <Link
            to={account.to}
            className={styles.iconButton}
            aria-label={`Account e impostazioni: ${account.name}`}
          >
            <span className={styles.avatar} aria-hidden="true">
              {account.name.trim().charAt(0).toLocaleUpperCase('it-IT')}
            </span>
          </Link>
        )}
      </header>
      <main className={styles.main}>
        {/* The heading already gives screen readers the whole title: this copy is for the eyes. */}
        {titleCut && (
          <p className={styles.fullTitle} aria-hidden="true">
            {title}
          </p>
        )}
        {children}
      </main>
      {actions && (
        <footer className={styles.footer} data-tone={actionsTone}>
          {actions}
        </footer>
      )}
    </div>
  );
}
