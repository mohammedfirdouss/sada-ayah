import styles from "./topics.module.css";

export function QulCredit() {
  return (
    <p className={styles.credit}>
      Data:{" "}
      <a href="https://qul.tarteel.ai" target="_blank" rel="noreferrer">
        Tarteel QUL
      </a>
    </p>
  );
}
