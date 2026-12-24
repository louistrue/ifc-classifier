const content = {
  en: `## Working with Classifications

The **Classifications** panel lets you organize elements by creating custom categories or importing standard sets like Uniclass 2015 or eBKP-H.

1. **Create manually** - Click "Add New Classification" and define your own codes and names.
2. **Import a standard set** - Use the three-dot menu to load pre-defined classification systems.
3. **Assign elements** - Select items in 3D, then click "Assign Selected Element" next to a classification.
- Load any **Uniclass 2015** table (**Ss**, **EF**, **Pr**, and all other NBS tables) from the **Uniclass 2015** submenu, or load **eBKP‑H**, **CFC**, or **eCCC‑Bat**.
- Create custom entries with a code, name and color.
- Use the color switch to apply all classification colors or restore the original model appearance.
- Highlight a classification to see its elements in 3D. Use the speed dial to edit or remove it.
- Import or export classifications as **JSON** or **Excel** files.
- When an element, type, or material is selected (from 3D or the **Spatial**, **Types**, or **Materials** tabs in the Model Explorer), you can assign or remove it using the buttons at the bottom of the panel.
- Hovering the count in the table shows how many classified objects are elements, types, and materials.
- In 3D view, classified types and materials colour their elements. A direct element classification takes precedence over a type classification, which takes precedence over a material classification.
- Exporting IFC writes classifications directly to the assigned elements, types, and materials.
`,
  de: `## Mit Klassifizierungen arbeiten

Das **Klassifizierungen**-Panel hilft dir, Elemente durch benutzerdefinierte Kategorien oder Standardsets wie Uniclass 2015 oder eBKP-H zu organisieren.

1. **Manuell erstellen** - Klicke auf «Neue Klassifizierung hinzufügen» und definiere eigene Codes und Namen.
2. **Standardset importieren** - Über das Drei-Punkt-Menü vordefinierte Klassifikationssysteme laden.
3. **Elemente zuweisen** - Wähle Objekte in 3D aus und klicke dann auf «Ausgewähltes Element zuweisen».
- Lade beliebige **Uniclass 2015**-Tabellen (**Ss**, **EF**, **Pr** und alle weiteren NBS-Tabellen) über das Untermenü **Uniclass 2015**, oder lade **eBKP‑H**, **CFC** bzw. **eCCC‑Bat**.
- Erstelle eigene Einträge mit Code, Name und Farbe.
- Mit dem Farbschalter kannst du alle Klassifizierungsfarben anwenden oder das ursprüngliche Modell wiederherstellen.
- Markiere eine Klassifizierung, um ihre Elemente in 3D zu sehen. Über das Speed-Dial kannst du sie bearbeiten oder entfernen.
- Klassifizierungen lassen sich als **JSON** oder **Excel** importieren bzw. exportieren.
- Bei ausgewähltem Element, Typ oder Material (aus der 3D-Ansicht oder den Tabs **Räumlich**, **Typen** und **Materialien** im Modell-Explorer) kannst du es unten im Panel zuweisen oder entfernen.
- Der Tooltip auf der Anzahl zeigt die Aufteilung in Elemente, Typen und Materialien.
- In der 3D-Ansicht färben klassifizierte Typen und Materialien ihre Elemente ein. Direkte Element-Klassifizierungen haben Vorrang vor Typen, und Typen vor Materialien.
- Beim IFC-Export werden Klassifizierungen direkt an die zugewiesenen Elemente, Typen und Materialien geschrieben.
`,
  fr: `## Travailler avec les classifications

Le panneau **Classifications** vous permet d'organiser les éléments en créant des catégories personnalisées ou en important des ensembles standards comme Uniclass 2015 ou eBKP-H.

1. **Créer manuellement** - Cliquez sur « Ajouter une nouvelle classification » et définissez vos propres codes et noms.
2. **Importer un ensemble standard** - Utilisez le menu à trois points pour charger des systèmes de classification prédéfinis.
3. **Assigner des éléments** - Sélectionnez des éléments en 3D, puis cliquez sur « Assigner l'élément sélectionné ».
- Chargez n'importe quelle table **Uniclass 2015** (**Ss**, **EF**, **Pr** et toutes les autres tables NBS) depuis le sous-menu **Uniclass 2015**, ou chargez **eBKP‑H**, **CFC** ou **eCCC‑Bat**.
- Créez des entrées personnalisées avec un code, un nom et une couleur.
- Utilisez le sélecteur de couleur pour appliquer toutes les couleurs de classification ou restaurer l'apparence d'origine du modèle.
- Surlignez une classification pour voir ses éléments en 3D. Utilisez le bouton d'action rapide pour la modifier ou la supprimer.
- Importez ou exportez des classifications sous forme de fichiers **JSON** ou **Excel**.
- Lorsqu'un élément, un type ou un matériau est sélectionné (en 3D ou depuis les onglets **Spatial**, **Types** ou **Matériaux** de l'explorateur), vous pouvez l'assigner ou le retirer à l'aide des boutons en bas du panneau.
- L'infobulle du compteur détaille le nombre d'éléments, de types et de matériaux classifiés.
- En vue 3D, les types et matériaux classifiés colorent leurs éléments : une classification directe sur un élément prime sur celle de son type, qui prime sur celle de son matériau.
- L'export IFC écrit les classifications directement sur les éléments, types et matériaux assignés.
`,
  it: `## Lavorare con le classificazioni

Il pannello **Classificazioni** ti permette di organizzare gli elementi creando categorie personalizzate o importando set standard come Uniclass 2015 o eBKP-H.

1. **Crea manualmente** - Fai clic su «Aggiungi nuova classificazione» e definisci i tuoi codici e nomi.
2. **Importa un set standard** - Usa il menu a tre punti per caricare sistemi di classificazione predefiniti.
3. **Assegna elementi** - Seleziona elementi in 3D, poi fai clic su «Assegna elemento selezionato».
- Carica qualsiasi tabella **Uniclass 2015** (**Ss**, **EF**, **Pr** e tutte le altre tabelle NBS) dal sottomenu **Uniclass 2015**, oppure carica **eBKP‑H**, **CFC** o **eCCC‑Bat**.
- Crea voci personalizzate con codice, nome e colore.
- Usa l'interruttore colore per applicare tutti i colori di classificazione o ripristinare l'aspetto originale del modello.
- Evidenzia una classificazione per vedere i suoi elementi in 3D. Usa il pulsante rapido per modificarla o rimuoverla.
- Importa o esporta classificazioni come file **JSON** o **Excel**.
- Quando un elemento, un tipo o un materiale è selezionato (in 3D o dalle schede **Spaziale**, **Tipi** o **Materiali** dell'esploratore), puoi assegnarlo o rimuoverlo usando i pulsanti in fondo al pannello.
- Il tooltip sul conteggio mostra quanti oggetti classificati sono elementi, tipi e materiali.
- Nella vista 3D i tipi e i materiali classificati colorano i propri elementi: una classificazione diretta prevale su quella del tipo, che prevale su quella del materiale.
- L'esportazione IFC scrive le classificazioni direttamente sugli elementi, tipi e materiali assegnati.
`};
export default content;
