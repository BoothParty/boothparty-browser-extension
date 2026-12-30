# boothparty-browser-extension

Extension Chrome interne de BoothParty, destinée à regrouper les outils navigateur
de l'activité. Première fonctionnalité : le suivi des workflows n8n dans Notion.

## Suivi des workflows n8n dans Notion

Affiche une pilule flottante (style "Dynamic Island") en haut de vos pages Notion
quand vous cliquez sur un bouton qui déclenche un workflow n8n. La pilule montre
le nom du workflow, un spinner, et le temps d'exécution écoulé, jusqu'à la fin
(succès ✓ ou erreur ✕).

## Installation (mode développeur)

1. Ouvrez `chrome://extensions` dans Chrome.
2. Activez le **Mode développeur** (interrupteur en haut à droite).
3. Cliquez sur **Charger l'extension non empaquetée**.
4. Sélectionnez le dossier du projet (`boothparty-browser-extension/` après un clone).
5. L'icône de l'extension apparaît dans la barre d'outils.

Répétez ces étapes sur le PC de votre copine (Windows) : le dossier fonctionne
tel quel, aucune adaptation nécessaire.

## Configuration

1. Cliquez sur l'icône de l'extension dans la barre d'outils Chrome.
2. Renseignez :
   - **URL de votre instance n8n** : ex. `https://n8n.mondomaine.com` (sans `/` final)
   - **Clé API n8n** : générée dans n8n via *Settings → n8n API → Create an API key*
   - **Boutons Notion suivis** : le texte exact de chaque bouton Notion
     (déjà pré-rempli avec "Generate frames" et "Generate contract")
3. Cliquez sur **Enregistrer**.

## Prérequis côté n8n

- L'instance n8n doit être accessible en HTTPS (ou HTTP réseau local) depuis le
  navigateur de chaque utilisateur.
- Une clé API doit être générée (Settings → n8n API).
- Aucune modification des workflows existants n'est nécessaire : la détection
  se fait par nom de workflow + fenêtre temporelle (~20s) autour du clic.

## Fonctionnement

1. Vous cliquez sur un bouton Notion (ex. "Generate frames"), qui appelle son
   webhook n8n comme d'habitude.
2. Le content script détecte le clic et affiche immédiatement la pilule en
   état "démarrage…".
3. En parallèle, l'extension interroge l'API n8n (`/api/v1/executions`) toutes
   les 1,5s pour retrouver l'exécution qui vient de démarrer, en matchant le
   nom du workflow et l'horodatage.
4. Une fois l'exécution identifiée, le statut est suivi jusqu'à `success` ou
   `error`, avec le chrono qui défile en temps réel.
5. À la fin, la pilule affiche ✓ ou ✕ puis se rétracte automatiquement.

## Limites connues

- La pilule ne s'affiche que dans les onglets Chrome ouverts sur `notion.so`,
  pas par-dessus le bureau (contrainte des extensions Chrome).
- Si le nom du workflow n8n ne contient pas (même partiellement) le texte du
  bouton Notion configuré, la correspondance échouera. Ajustez le champ dans
  les options si besoin (ex. mettre le nom exact du workflow n8n plutôt que
  le texte du bouton, s'ils diffèrent).
- Le polling ajoute jusqu'à ~1,5s de latence de détection après le clic
  (l'affichage initial "démarrage…" est en revanche instantané).

## Fichiers du projet

- `manifest.json` — déclaration de l'extension (Manifest V3)
- `background.js` — service worker : polling API n8n, suivi des exécutions
- `content.js` — détection du clic Notion + pilotage de la pilule
- `pill.css` — style visuel de la pilule
- `options.html` / `options.js` — page de configuration
- `icons/` — icônes de l'extension
