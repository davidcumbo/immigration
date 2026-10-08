# Cópias de segurança externas da base de dados (AWS)

Todas as noites, uma cópia completa da base de dados da plataforma é feita, testada, cifrada e
guardada na sua conta AWS, em Paris. É independente do Supabase: se a conta do Supabase se perder,
as cópias continuam lá.

O runbook técnico, com todos os detalhes, está em `docs/runbooks/offsite-backup.md`.

## O que tem e quanto custa

- **Servidor de cópias.** Um servidor pequeno no Lightsail (`himmih-backup`, Paris) faz a cópia
  todas as noites, entre as 03:23 e as 06:23 UTC.
- **Cópias diárias.** Ficam no bucket S3 `himmih-db-backup-…` durante cerca de 35 dias, mais 30
  dias como versão antiga.
- **Cópias mensais.** Ficam cerca de 400 dias.
- **Teste de cada cópia.** Antes de enviar, o servidor restaura a cópia numa base de dados de teste
  e confirma que todas as tabelas têm as mesmas linhas.
- **Alertas por email.** Recebe um email se uma cópia falhar ou se não houver cópia nova há 30
  horas. Quando tudo corre bem, não recebe nada.
- **Custo.** Cerca de 7,50 dólares por mês, quase tudo o servidor.

## A chave privada: a regra mais importante

As cópias estão cifradas. Só abrem com a chave privada que está neste computador:

```
C:\Users\Dav HUSTLER\.himmih-backup\age-identity.txt
```

**Sem esta chave, nenhuma cópia pode ser aberta, por ninguém, nem pela AWS.** Guarde mais duas
cópias dela fora deste computador:

1. **Gestor de palavras-passe.** Abra o ficheiro no Bloco de Notas e copie as linhas para uma nota
   segura do gestor que usa.
2. **Em papel ou numa pen USB.** Imprima o ficheiro ou copie-o para uma pen, e guarde-a em casa,
   longe do computador.

Não envie a chave por email nem por mensagem, e não a ponha no Google Drive aberto. O servidor de
cópias não tem esta chave: mesmo que alguém o roube, não consegue abrir as cópias.

## O seu passo (uma vez, cerca de 10 minutos)

1. Entre na consola AWS com a conta **HIMMIH TRIP**.
2. Abra o **CloudShell**: o ícone `>_` no canto inferior esquerdo da consola. Depois carregue em
   **"Open in new browser tab"**. Sem isto, a opção "Download file" não aparece.
3. No CloudShell, abra o menu **Actions** e escolha **Upload file**. Envie o ficheiro
   `Documents\HIMMIH-copias-de-seguranca\himmih-backup-aws.sh`.
4. Escreva este comando e carregue em Enter:
   ```
   bash himmih-backup-aws.sh
   ```
5. Quando o script pedir, escreva o email que deve receber os alertas.
6. Ao fim de 3 a 5 minutos, o script pede para descarregar um ficheiro. Abra **Actions →
   Download file**, escreva `himmih-backup-handoff.json` e guarde-o na pasta **Transferências**
   (Downloads).
7. Volte ao CloudShell e carregue em Enter. O script apaga a cópia que ficou lá.
8. Abra o email "AWS Notification - Subscription Confirmation" e carregue em **Confirm
   subscription**.
9. Diga ao Claude: **"fiz o passo da AWS"**. A instalação do servidor, a ligação à base de dados
   e a primeira cópia ficam com o Claude.

Se o script parar com uma mensagem "PAROU", nada foi apagado. Mostre a mensagem ao Claude ou corra
o script de novo. Pode correr o script as vezes que quiser sem estragar nada.

## Os emails que pode receber

| Email | O que fazer |
|---|---|
| "first copy done" | Nada. A primeira cópia foi feita. |
| "copy made, but check it" | A cópia foi feita, mas uma verificação não passou. Mostre o email ao Claude. |
| "FAILED at …" | A cópia dessa noite falhou e o servidor volta a tentar. Mostre o email ao Claude. |
| "ALARM: himmih-backup-stale" | Não há cópia nova há mais de 30 horas, ou o servidor parou. Mostre o email ao Claude. |
| "OK: himmih-backup-stale" | O alarme voltou ao normal. |

## Uma verificação sua, uma vez por mês (1 minuto)

Os emails e o alarme vêm do próprio servidor de cópias. Se alguém tomasse conta dele, podia
calá-los. Por isso, uma vez por mês, abra a consola AWS → **S3** → o bucket `himmih-db-backup-…` →
pasta `daily/` → o mês atual. Deve ver um ficheiro por dia, com a data de hoje ou de ontem. Se
não vir, diga ao Claude.

De três em três meses, peça ao Claude um "treino de restauro". O Claude descarrega uma cópia,
abre-a com a chave privada e confirma que todas as tabelas estão lá. É a única verificação que
prova que as cópias abrem mesmo.

## Quando precisar de uma cópia

Diga ao Claude o que aconteceu, por exemplo "apagaram umas mensagens ontem" ou "perdemos o
Supabase". O Claude precisa da chave privada deste computador e da cópia certa do S3.
