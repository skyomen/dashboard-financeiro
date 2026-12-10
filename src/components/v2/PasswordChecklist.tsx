'use client';

/**
 * Checklist ao vivo das regras da senha (Tarefa 2): cada regra mostra
 * ✓ quando cumprida e ○ quando falta, atualizando a cada tecla. Usado
 * no primeiro acesso (login) e na etapa de senha do onboarding.
 */
import { PASSWORD_RULES } from '@/lib/auth/password-rules';

export default function PasswordChecklist({ password }: { password: string }) {
  return (
    <ul
      aria-label="Regras da senha"
      style={{ listStyle: 'none', margin: '10px 0 0', padding: 0, textAlign: 'left' }}
    >
      {PASSWORD_RULES.map((rule) => {
        const ok = rule.test(password);
        return (
          <li
            key={rule.id}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              fontSize: 13.5,
              lineHeight: 1.9,
              color: ok ? '#7ee2b8' : 'var(--ink-72)',
            }}
          >
            <span
              aria-hidden
              style={{
                display: 'inline-flex',
                width: 18,
                height: 18,
                borderRadius: '50%',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: 11,
                fontWeight: 800,
                background: ok ? 'rgba(126,226,184,.18)' : 'rgba(255,255,255,.08)',
                color: ok ? '#7ee2b8' : 'var(--ink-55)',
                flexShrink: 0,
              }}
            >
              {ok ? '✓' : '○'}
            </span>
            {rule.label}
          </li>
        );
      })}
    </ul>
  );
}
