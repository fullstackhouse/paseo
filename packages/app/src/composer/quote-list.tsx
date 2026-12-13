import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  type ForwardedRef,
  type ReactElement,
  type RefObject,
} from "react";
import {
  Text,
  View,
  type NativeSyntheticEvent,
  type TextInputKeyPressEventData,
} from "react-native";
import { StyleSheet, withUnistyles } from "react-native-unistyles";
import X from "lucide-react-native/icons/x";
import { useTranslation } from "react-i18next";
import type { QuoteComposerAttachment } from "@/attachments/types";
import { Button } from "@/components/ui/button";
import { FormTextInput } from "@/components/ui/form-field";
import type { EditingTextInputHandle } from "@/components/ui/text-input";
import type { Theme } from "@/styles/theme";

const QUOTE_MAX_HEIGHT = 160;

// Flush, with its frame reset: the composer frame around the quotes draws the focus.
const ThemedTextInput = withUnistyles(FormTextInput, (theme: Theme) => ({
  placeholderTextColor: theme.colors.foregroundMuted,
  selectionColor: theme.colors.foreground,
}));

let pendingCommentFocusId: string | null = null;

/** The quote with this id takes focus in its comment field when it appears in the composer. */
export function requestQuoteCommentFocus(id: string): void {
  pendingCommentFocusId = id;
}

function takeQuoteCommentFocus(id: string): boolean {
  if (pendingCommentFocusId !== id) return false;
  pendingCommentFocusId = null;
  return true;
}

type InputRef = RefObject<EditingTextInputHandle | null>;

function focusAtEnd(ref: InputRef | undefined): boolean {
  const input = ref?.current;
  if (!input) return false;
  input.focus();
  const end = input.getText().length;
  input.setSelection({ start: end, end });
  return true;
}

/** True when the caret sits at the very start with nothing selected (web only). */
function caretAtStart(ref: InputRef): boolean {
  const element = ref.current?.getNativeRef();
  if (!(element instanceof HTMLTextAreaElement || element instanceof HTMLInputElement)) {
    return false;
  }
  return element.selectionStart === 0 && element.selectionEnd === 0;
}

/** A web textarea grows with its text up to a cap, then scrolls. */
function useGrowingTextarea(ref: InputRef, text: string, maxHeight: number): void {
  useLayoutEffect(() => {
    const element = ref.current?.getNativeRef();
    if (!(element instanceof HTMLTextAreaElement)) return;
    element.style.height = "auto";
    element.style.height = `${Math.min(element.scrollHeight, maxHeight)}px`;
  }, [ref, text, maxHeight]);
}

interface ComposerQuoteListProps {
  quotes: readonly QuoteComposerAttachment[];
  disabled: boolean;
  onChangeQuote: (id: string, update: { text?: string; comment?: string }) => void;
  onRemove: (id: string) => void;
  /** Enter in a comment field, or removing the first quote, moves on to the message. */
  onFocusMessage: () => void;
  /** Whether any quote or comment field has focus; the composer frame shows it as its own. */
  onFocusChange?: (focused: boolean) => void;
}

interface RowFields {
  quote: InputRef;
  comment: InputRef;
}

export interface ComposerQuoteListHandle {
  /** Backspace at the start of the message steps up into the last quote's comment. */
  focusLastComment: () => boolean;
}

/**
 * Cited fragments in the order they were cited. Each quote is editable and has its own
 * comment field; Backspace walks up through them and removes an emptied quote, like text.
 */
export const ComposerQuoteList = forwardRef<ComposerQuoteListHandle, ComposerQuoteListProps>(
  function ComposerQuoteList(props, ref) {
    return <QuoteListBody {...props} handleRef={ref} />;
  },
);

function QuoteListBody({
  quotes,
  disabled,
  onChangeQuote,
  onRemove,
  onFocusMessage,
  onFocusChange,
  handleRef,
}: ComposerQuoteListProps & {
  handleRef: ForwardedRef<ComposerQuoteListHandle>;
}): ReactElement | null {
  const rows = useRef(new Map<string, RowFields>());
  // A focused field that unmounts with its row may never blur, so its row clears the focus.
  const focusedRowId = useRef<string | null>(null);
  const onFocusChangeRef = useRef(onFocusChange);
  onFocusChangeRef.current = onFocusChange;
  const setFocusedRow = useCallback((id: string | null) => {
    if (focusedRowId.current === id) return;
    focusedRowId.current = id;
    onFocusChangeRef.current?.(id !== null);
  }, []);
  const handleFieldFocus = useCallback((id: string) => setFocusedRow(id), [setFocusedRow]);
  const handleFieldBlur = useCallback(
    (id: string) => {
      if (focusedRowId.current === id) setFocusedRow(null);
    },
    [setFocusedRow],
  );
  const ids = useMemo(() => quotes.map((quote) => quote.id), [quotes]);
  useImperativeHandle(
    handleRef,
    () => ({
      focusLastComment: () => {
        const last = ids[ids.length - 1];
        return last ? focusAtEnd(rows.current.get(last)?.comment) : false;
      },
    }),
    [ids],
  );

  const register = useCallback(
    (id: string, fields: RowFields | null) => {
      if (fields) {
        rows.current.set(id, fields);
        return;
      }
      rows.current.delete(id);
      handleFieldBlur(id);
    },
    [handleFieldBlur],
  );

  const removeAndFocusPrevious = useCallback(
    (id: string) => {
      const previous = ids[ids.indexOf(id) - 1];
      onRemove(id);
      if (!previous || !focusAtEnd(rows.current.get(previous)?.comment)) onFocusMessage();
    },
    [ids, onFocusMessage, onRemove],
  );

  if (quotes.length === 0) return null;
  return (
    <View style={styles.list} testID="composer-quote-list">
      {quotes.map((quote, index) => (
        <QuoteRow
          key={quote.id}
          quote={quote}
          number={index + 1}
          disabled={disabled}
          register={register}
          onChangeQuote={onChangeQuote}
          onRemove={removeAndFocusPrevious}
          onSubmitComment={onFocusMessage}
          onFieldFocus={handleFieldFocus}
          onFieldBlur={handleFieldBlur}
        />
      ))}
    </View>
  );
}

interface QuoteRowProps {
  quote: QuoteComposerAttachment;
  number: number;
  disabled: boolean;
  register: (id: string, fields: RowFields | null) => void;
  onChangeQuote: (id: string, update: { text?: string; comment?: string }) => void;
  onRemove: (id: string) => void;
  onSubmitComment: () => void;
  onFieldFocus: (id: string) => void;
  onFieldBlur: (id: string) => void;
}

function QuoteRow({
  quote,
  number,
  disabled,
  register,
  onChangeQuote,
  onRemove,
  onSubmitComment,
  onFieldFocus,
  onFieldBlur,
}: QuoteRowProps): ReactElement {
  const { t } = useTranslation();
  const quoteRef = useRef<EditingTextInputHandle | null>(null);
  const commentRef = useRef<EditingTextInputHandle | null>(null);
  const { id } = quote;
  useGrowingTextarea(quoteRef, quote.text, QUOTE_MAX_HEIGHT);

  useEffect(() => {
    register(id, { quote: quoteRef, comment: commentRef });
    if (takeQuoteCommentFocus(id)) commentRef.current?.focus();
    return () => register(id, null);
  }, [id, register]);

  const handleQuoteChange = useCallback(
    (text: string) => onChangeQuote(id, { text }),
    [id, onChangeQuote],
  );
  const handleCommentChange = useCallback(
    (comment: string) => onChangeQuote(id, { comment }),
    [id, onChangeQuote],
  );
  const handleRemove = useCallback(() => onRemove(id), [id, onRemove]);
  const handleFocus = useCallback(() => onFieldFocus(id), [id, onFieldFocus]);
  const handleBlur = useCallback(() => onFieldBlur(id), [id, onFieldBlur]);

  // Backspace in an empty quote removes the row, like deleting an emptied paragraph, but
  // only once its comment is empty too, so a written comment is never thrown away.
  const handleQuoteKeyPress = useCallback(
    (event: NativeSyntheticEvent<TextInputKeyPressEventData>) => {
      if (event.nativeEvent.key !== "Backspace") return;
      if (quoteRef.current?.getText() || commentRef.current?.getText()) return;
      event.preventDefault();
      onRemove(id);
    },
    [id, onRemove],
  );
  // Backspace at the start of the comment steps up into the quote above it.
  const handleCommentKeyPress = useCallback(
    (event: NativeSyntheticEvent<TextInputKeyPressEventData>) => {
      if (event.nativeEvent.key !== "Backspace" || !caretAtStart(commentRef)) return;
      event.preventDefault();
      focusAtEnd(quoteRef);
    },
    [],
  );

  return (
    <View style={styles.row} testID="composer-quote-row">
      <View style={styles.number}>
        <Text style={styles.numberText}>{number}</Text>
      </View>
      <View style={styles.body}>
        <View style={styles.quote}>
          <ThemedTextInput
            ref={quoteRef}
            testID="composer-quote-text"
            appearance="flush"
            frameStyle={styles.bareFrame}
            inputStyle={styles.quoteInput}
            multiline
            initialValue={quote.text}
            onChangeText={handleQuoteChange}
            onKeyPress={handleQuoteKeyPress}
            onFocus={handleFocus}
            onBlur={handleBlur}
            editable={!disabled}
            accessibilityLabel={t("composer.attachments.quoteText", { number })}
          />
        </View>
        <ThemedTextInput
          ref={commentRef}
          testID="composer-quote-comment"
          appearance="flush"
          frameStyle={styles.bareFrame}
          inputStyle={styles.comment}
          initialValue={quote.comment ?? ""}
          onChangeText={handleCommentChange}
          onKeyPress={handleCommentKeyPress}
          onFocus={handleFocus}
          onBlur={handleBlur}
          onSubmitEditing={onSubmitComment}
          blurOnSubmit={false}
          editable={!disabled}
          placeholder={t("composer.attachments.quoteComment", { number })}
          accessibilityLabel={t("composer.attachments.quoteComment", { number })}
        />
      </View>
      <Button
        variant="ghost"
        size="sm"
        leftIcon={X}
        onPress={handleRemove}
        disabled={disabled}
        accessibilityLabel={t("composer.attachments.removeQuote", { number })}
        testID="composer-quote-remove"
      />
    </View>
  );
}

const styles = StyleSheet.create((theme) => ({
  list: {
    gap: theme.spacing[2],
  },
  row: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: theme.spacing[2],
  },
  number: {
    width: 20,
    height: 20,
    marginTop: 1,
    borderRadius: theme.borderRadius.full,
    backgroundColor: theme.colors.surface3,
    alignItems: "center",
    justifyContent: "center",
  },
  numberText: {
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.sm,
    fontWeight: theme.fontWeight.medium,
  },
  body: {
    flex: 1,
    minWidth: 0,
    gap: theme.spacing[1],
  },
  quote: {
    borderLeftWidth: 3,
    borderLeftColor: theme.colors.borderAccent,
    paddingLeft: theme.spacing[2],
  },
  bareFrame: {
    minHeight: 0,
    paddingHorizontal: 0,
    paddingVertical: 0,
    borderRadius: 0,
    backgroundColor: "transparent",
  },
  quoteInput: {
    color: theme.colors.foregroundMuted,
    fontSize: theme.fontSize.base,
    padding: 0,
  },
  comment: {
    color: theme.colors.foreground,
    fontSize: theme.fontSize.base,
    paddingVertical: theme.spacing[1],
  },
}));
