# Ponto

Aplicativo desktop local para registrar jornadas, calcular banco de horas, administrar ajustes e gerar relatórios mensais em PDF.

## Requisitos

- Node.js 22 ou superior
- npm

## Desenvolvimento

```powershell
npm install
npm run dev
```

Na primeira execução, crie o PIN do gestor e cadastre o primeiro colaborador. Para gerar o instalador do Windows, execute `npm run package`. Os testes das regras de saldo podem ser executados com `npm test`.

## Dados e atualizações

O SQLite é armazenado fora da pasta de instalação, em `%APPDATA%\Ponto\ponto.sqlite`. As migrações são aplicadas na inicialização; atualizar ou reinstalar o aplicativo não substitui esse arquivo.

O PIN do gestor é armazenado como hash com salt. O banco contém dados pessoais, portanto o computador e a conta do Windows devem permanecer protegidos e o arquivo deve ser incluído em backups seguros.

## Regras do saldo

- Os pontos seguem a sequência entrada, saída para almoço, retorno do almoço e saída.
- Dias de jornada e feriados são configuráveis. Trabalho em folga/feriado é creditado integralmente ao banco.
- Em dias de jornada, o saldo é a diferença entre o tempo trabalhado e a carga diária cadastrada; saldo negativo reduz o banco.
- Somente dias com as quatro marcações válidas são considerados. Dias incompletos não geram crédito nem débito.
- Ajustes só alteram os registros depois da aprovação do gestor com PIN.
- O relatório mensal inclui todos os dias do mês e campos para assinaturas.
