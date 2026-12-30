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

Le dossier fonctionne tel quel sur macOS et Windows : répétez ces étapes sur chaque
poste.

## Configuration

1. Cliquez sur l'icône de l'extension dans la barre d'outils Chrome.
2. Renseignez :
   - **URL de votre instance n8n** : ex. `https://n8n.mondomaine.com` (sans `/` final)
   - **Clé API n8n** : générée dans n8n via *Settings → n8n API → Create an API key*
3. Cliquez sur **Rafraîchir la liste des workflows**.
4. Pour chaque bouton Notion suivi, vérifiez son texte et **choisissez le workflow
   n8n correspondant**. "Generate frames" et "Generate contract" sont pré-remplis,
   mais un bouton sans workflow associé est ignoré.
5. Cliquez sur **Enregistrer**.

## Prérequis côté n8n

- L'instance n8n doit être accessible en HTTPS (ou HTTP réseau local) depuis le
  navigateur de chaque utilisateur.
- Une clé API doit être générée (Settings → n8n API).
- Aucune modification des workflows existants n'est nécessaire : la détection
  se fait par ID de workflow + heure de démarrage (de 5s avant à 20s après le clic).
- Les exécutions doivent être enregistrées par n8n (réglage *Save executions*),
  sinon l'extension ne peut pas connaître leur résultat.

## Fonctionnement

1. Vous cliquez sur un bouton Notion (ex. "Generate frames"), qui appelle son
   webhook n8n comme d'habitude.
2. Le content script détecte le clic et affiche immédiatement la pilule
   avec un chrono.
3. En parallèle, l'extension interroge l'API n8n (`/api/v1/executions`) toutes
   les 1,5s pour retrouver l'exécution lancée par le clic, en cours ou déjà
   terminée. Deux clics ne suivent jamais la même exécution.
4. Une fois l'exécution identifiée, le statut est suivi jusqu'à `success` ou
   `error`, avec le chrono qui défile en temps réel. Les coupures réseau
   passagères sont tolérées (10 échecs d'affilée avant abandon).
5. À la fin, la pilule affiche ✓ ou ✕ puis se rétracte automatiquement, et une
   notification système est envoyée.

Si plusieurs workflows tournent en même temps, les pilules s'empilent et se
déplient au survol.

## Limites connues

- La pilule ne s'affiche que dans les onglets Chrome ouverts sur `notion.so`,
  pas par-dessus le bureau (contrainte des extensions Chrome).
- Tout élément cliquable de Notion dont le texte contient celui d'un bouton suivi
  (un lien vers une page, par exemple) affiche aussi la pilule.
- Recharger la page Notion fait disparaître la pilule ; la notification de fin
  est tout de même envoyée.
- Le polling ajoute jusqu'à ~1,5s de latence de détection après le clic
  (l'affichage de la pilule est en revanche instantané).

## Organisation du projet

```
manifest.json          déclaration de l'extension (Manifest V3)
background.js          point d'entrée du service worker, importe chaque feature
options.html           page de réglages commune
icons/                 icônes de l'extension
features/
  n8n-pill/            suivi des workflows n8n dans Notion
    background.js      polling de l'API n8n, suivi des exécutions
    content.js         détection du clic Notion, pilotage de la pilule
    pill.css           style de la pilule
    options.js         réglages n8n et boutons suivis
```

### Ajouter une feature

1. Créez `features/<nom>/` avec les fichiers dont elle a besoin.
2. Si elle a un `background.js`, importez-le dans le `background.js` racine.
3. Si elle agit sur des pages web, ajoutez une entrée `content_scripts` dans
   `manifest.json`, limitée aux sites concernés.
4. Si elle a des réglages, ajoutez sa section et son script dans `options.html`.

## CI et build

Chaque PR et chaque push sur `main` lancent les tests et construisent le zip de
l'extension, téléchargeable dans l'onglet *Actions* du repo (artefact `extension`).
En local : `npm test` et `npm run build` (aucune dépendance à installer).

### Releases

Chaque fusion dans `main` crée une release GitHub avec le zip de l'extension. Le
dernier chiffre de la version augmente tout seul (`1.0.0`, `1.0.1`…). Pour passer à
`1.1.0` ou `2.0.0`, changez `version` dans `manifest.json`.

Le numéro calculé n'est écrit que dans le zip : une extension chargée depuis un
clone du repo affiche toujours la version de `manifest.json`.

### Mettre à jour un poste

Remplacez le contenu du dossier de l'extension par celui du zip de la dernière
release (ou faites un `git pull` dans un clone), puis cliquez sur le bouton de
rechargement dans `chrome://extensions`. Gardez le même dossier pour conserver les
réglages.
