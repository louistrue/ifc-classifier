const content = {
  en: `## Automating with Rules

The **Rules** panel helps you automatically classify elements based on their properties.

1. **Create a rule** - Click "Add New Rule" and set up conditions.
2. **Define conditions** - Choose properties such as \`Ifc Class\` equals \`IfcColumn\` and \`Type Name\` contains \`COL-\`.
3. **Set classification** - Pick which classification to apply when conditions match.
4. **Run the rule** - Elements matching your criteria get classified automatically.

### Rule Targets

Each rule has an optional **Target** that decides what kind of IFC objects it classifies:

- **Elements and types** (default) - Evaluates both occurrences and type objects.
- **Elements only** - Matches element occurrences only.
- **Types only** - Matches IFC type objects using their own attributes and property sets. Both \`Name\` and \`Type Name\` read the type's own name.
- **Materials only** - Matches \`IfcMaterial\` objects using \`Name\`, \`Description\`, \`Category\`, and material property sets.

### Type Name vs ObjectType

- **Type Name** reads the \`Name\` of the linked IFC type object (for example \`IfcColumnType.Name\` linked through \`IfcRelDefinesByType\`), or the type's own \`Name\` when the target is **Types only**.
- **ObjectType** reads only the occurrence's own \`ObjectType\` attribute, which is often empty when elements use a type object.

### Saving and Loading Rules

Clicking **Save Rule** keeps the rule in the current browser session. To keep your rules across sessions or share them between projects, click **Save to file** in the panel header to download them as JSON or Excel (including each rule's target), and use **Load from file** to reload them later.`,
  de: `## Automatisierung mit Regeln

Das **Regeln**-Panel hilft dir, Elemente automatisch anhand ihrer Eigenschaften zu klassifizieren.

1. **Regel erstellen** - Klicke auf "Neue Regel hinzufügen" und richte Bedingungen ein.
2. **Bedingungen definieren** - Wähle Eigenschaften wie \`Ifc Class\` gleich \`IfcColumn\` und \`Type Name\` enthält \`COL-\`.
3. **Klassifizierung festlegen** - Bestimme, welche Klassifizierung angewendet wird, wenn Bedingungen erfüllt sind.
4. **Regel ausführen** - Elemente, die deinen Kriterien entsprechen, werden automatisch klassifiziert.

### Regelziele

Jede Regel besitzt ein optionales **Ziel**, das festlegt, welche IFC-Objekte klassifiziert werden:

- **Elemente und Typen** (Standard) - Prüft sowohl Instanzen als auch Typobjekte.
- **Nur Elemente** - Prüft ausschließlich Element-Instanzen.
- **Nur Typen** - Prüft IFC-Typobjekte anhand ihrer eigenen Attribute und Eigenschaftssätze. Sowohl \`Name\` als auch \`Type Name\` lesen den Namen des Typs.
- **Nur Materialien** - Prüft \`IfcMaterial\`-Objekte anhand von \`Name\`, \`Description\`, \`Category\` und Material-Eigenschaftssätzen.

### Type Name vs. ObjectType

- **Type Name** liest das Attribut \`Name\` des verknüpften IFC-Typobjekts (z. B. \`IfcColumnType.Name\` über \`IfcRelDefinesByType\`), oder bei **Nur Typen** das eigene \`Name\`-Attribut des Typs.
- **ObjectType** liest ausschließlich das eigene \`ObjectType\`-Attribut der Instanz, das bei typisierten Elementen häufig leer ist.

### Regeln speichern und laden

Ein Klick auf **Regel speichern** hält die Regel nur in der aktuellen Browser-Sitzung. Um Regeln dauerhaft zu sichern oder in anderen Projekten wiederzuverwenden, klicke oben im Panel auf **Als Datei speichern** (JSON oder Excel, inkl. Regelziel) und lade sie später über **Aus Datei laden** wieder hinein.`,
  fr: `## Automatisation avec les règles

Le panneau **Règles** vous aide à classifier automatiquement les éléments selon leurs propriétés.

1. **Créer une règle** - Cliquez sur "Ajouter une nouvelle règle" et configurez les conditions.
2. **Définir les conditions** - Choisissez des propriétés comme \`Ifc Class\` égal à \`IfcColumn\` et \`Type Name\` contient \`COL-\`.
3. **Définir la classification** - Sélectionnez quelle classification appliquer quand les conditions correspondent.
4. **Exécuter la règle** - Les éléments correspondant à vos critères sont classifiés automatiquement.

### Cibles des règles

Chaque règle dispose d'une **Cible** optionnelle qui détermine quels objets IFC sont classifiés :

- **Éléments et types** (par défaut) - Évalue à la fois les occurrences et les objets types.
- **Éléments uniquement** - Ne correspond qu'aux occurrences d'éléments.
- **Types uniquement** - Correspond aux objets types IFC selon leurs propres attributs et jeux de propriétés. \`Name\` et \`Type Name\` lisent tous deux le nom du type.
- **Matériaux uniquement** - Correspond aux objets \`IfcMaterial\` selon \`Name\`, \`Description\`, \`Category\` et leurs jeux de propriétés matériaux.

### Type Name vs ObjectType

- **Type Name** lit le \`Name\` de l'objet type IFC associé (par exemple \`IfcColumnType.Name\` relié via \`IfcRelDefinesByType\`), ou le propre \`Name\` du type lorsque la cible est **Types uniquement**.
- **ObjectType** lit uniquement l'attribut \`ObjectType\` propre à l'occurrence, qui est souvent vide lorsqu'un objet type est utilisé.

### Enregistrer et charger des règles

Cliquer sur **Enregistrer la règle** conserve la règle uniquement pour la session en cours. Pour réutiliser vos règles plus tard ou dans d'autres projets, utilisez **Enregistrer dans un fichier** dans l'en-tête du panneau (JSON ou Excel, incluant la cible de chaque règle) et **Charger depuis un fichier** pour les recharger.`,
  it: `## Automatizzazione con le regole

Il pannello **Regole** ti aiuta a classificare automaticamente gli elementi in base alle loro proprietà.

1. **Crea una regola** - Fai clic su "Aggiungi nuova regola" e imposta le condizioni.
2. **Definisci le condizioni** - Scegli proprietà come \`Ifc Class\` uguale a \`IfcColumn\` e \`Type Name\` contiene \`COL-\`.
3. **Imposta la classificazione** - Scegli quale classificazione applicare quando le condizioni corrispondono.
4. **Esegui la regola** - Gli elementi che corrispondono ai tuoi criteri vengono classificati automaticamente.

### Destinazioni delle regole

Ogni regola ha una **Destinazione** opzionale che stabilisce quali oggetti IFC classificare:

- **Elementi e tipi** (predefinito) - Valuta sia le istanze sia gli oggetti tipo.
- **Solo elementi** - Corrisponde solo alle istanze degli elementi.
- **Solo tipi** - Corrisponde agli oggetti tipo IFC usando i loro attributi e set di proprietà. Sia \`Name\` sia \`Type Name\` leggono il nome del tipo.
- **Solo materiali** - Corrisponde agli oggetti \`IfcMaterial\` usando \`Name\`, \`Description\`, \`Category\` e i set di proprietà dei materiali.

### Type Name vs ObjectType

- **Type Name** legge il \`Name\` dell'oggetto tipo IFC collegato (ad esempio \`IfcColumnType.Name\` tramite \`IfcRelDefinesByType\`), oppure il \`Name\` del tipo stesso quando la destinazione è **Solo tipi**.
- **ObjectType** legge solo l'attributo \`ObjectType\` dell'istanza stessa, che spesso è vuoto quando viene usato un oggetto tipo.

### Salvare e caricare le regole

Fare clic su **Salva regola** mantiene la regola solo nella sessione corrente del browser. Per conservare le regole tra una sessione e l'altra o riutilizzarle in altri progetti, usa **Salva su file** nell'intestazione del pannello (JSON o Excel, inclusa la destinazione) e **Carica da file** per ricaricarle in seguito.`
};
export default content;
