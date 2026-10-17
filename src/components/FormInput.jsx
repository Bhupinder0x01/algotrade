/**
 * Reusable form input component with label, input, and error message.
 */
export default function FormInput({ label, name, error, ...inputProps }) {
  return (
    <>
      <label className="field">
        <span className="field-label">{label}</span>
        <input
          name={name}
          aria-invalid={!!error}
          aria-describedby={error ? `${name}-error` : undefined}
          className={error ? 'field-invalid' : ''}
          {...inputProps}
        />
      </label>
      {error && (
        <p className="field-error" id={`${name}-error`} role="alert">
          {error}
        </p>
      )}
    </>
  );
}
