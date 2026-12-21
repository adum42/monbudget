// « Enregistrer & nouvelle » (#128) : enregistre puis rouvre une modale vide, pour saisir à la suite.
// Sans connexion : Supabase simulé en mémoire. Lancés à 1280 et 390 px.
const {test,expect,nouvelleOperation}=require('./outils');

const NOUVELLE='#tx-modal-save-new';

// La modale est ouverte et vide, comme après « + Nouvelle opération », sauf la date (gardée, #130).
async function verifierVide(page,date='2026-11-04'){
  await expect(page.locator('#tx-modal')).toHaveClass(/open/);
  await expect(page.locator('#tx-modal-title')).toHaveText('− Nouvelle sortie');
  await expect(page.locator('#modal-tx-desc')).toHaveValue('');
  await expect(page.locator('#modal-tx-desc')).toBeFocused();
  await expect(page.locator('#modal-tx-amount')).toHaveValue('');
  await expect(page.locator('#modal-tx-date')).toHaveValue(date);
  await expect(page.locator('#modal-tx-compte')).toHaveValue('k1');
  await expect(page.locator('#modal-tx-cat')).toHaveValue('');
  await expect(page.locator('#modal-tx-note')).toHaveValue('');
  await expect(page.locator('#tc-btn-non')).toHaveClass(/active-non/);
  await expect(page.locator('#modal-tx-epingle')).toBeChecked();
}

test('trois saisies à la suite : fenêtre vidée à chaque fois, liste et solde à jour',async({app,base})=>{
  await nouvelleOperation(app,'entrée');
  await app.fill('#modal-tx-desc','TEST QA Prime');
  await app.fill('#modal-tx-amount','150');
  await app.fill('#modal-tx-date','2026-11-02');
  await app.selectOption('#modal-tx-compte','k2');
  await app.selectOption('#modal-tx-cat','c2');
  await app.fill('#modal-tx-note','TEST QA note');
  await app.click('#tc-btn-oui');
  await app.click(NOUVELLE);
  await verifierVide(app,'2026-11-02');
  await expect(app.locator('#tx-modal-ok')).toHaveText('✓ Entrée enregistrée : TEST QA Prime (150,00 €)');

  await app.fill('#modal-tx-desc','TEST QA Pain <b>gras</b>');
  await app.fill('#modal-tx-amount','4.2');
  await app.click(NOUVELLE);
  await verifierVide(app,'2026-11-02');
  await expect(app.locator('#tx-modal-ok')).toHaveText('✓ Sortie enregistrée : TEST QA Pain <b>gras</b> (4,20 €)');

  // La dernière avec le bouton habituel : la fenêtre se ferme.
  await app.fill('#modal-tx-desc','TEST QA Cinéma');
  await app.fill('#modal-tx-amount','11.6');
  await app.click('#tx-modal-save');
  await expect(app.locator('#tx-modal')).not.toHaveClass(/open/);

  expect(base.ecritures.map(e=>e.methode)).toEqual(['POST','POST','POST']);
  expect(base.ecritures.map(e=>e.corps[0])).toMatchObject([
    {description:'TEST QA Prime',type:'entrée',montant:150,date:'2026-11-02',compte_id:'k2',categorie_id:'c2'},
    {description:'TEST QA Pain <b>gras</b>',type:'sortie',montant:4.2,date:'2026-11-02',compte_id:'k1',categorie_id:null},
    {description:'TEST QA Cinéma',type:'sortie',montant:11.6}]);
  for(const d of ['TEST QA Prime','TEST QA Pain','TEST QA Cinéma']) await expect(app.locator('.tx-item',{hasText:d})).toHaveCount(1);
  await app.getByRole('button',{name:'Comptes',exact:true}).click();
  await expect(app.locator('.compte-card',{hasText:'TEST QA Compte courant'}).locator('.compte-solde-actuel')).toHaveText(/2\s330,00 €/);
});

test('date gardée sur la série, même changée en route ; « + Nouvelle opération » repart sur la date du jour',async({app})=>{
  await nouvelleOperation(app);
  for(const [desc,date] of [['TEST QA A','2026-11-01'],['TEST QA B','2026-11-03']]){
    await app.fill('#modal-tx-desc',desc);
    await app.fill('#modal-tx-amount','5');
    await app.fill('#modal-tx-date',date);
    await app.click(NOUVELLE);
    await verifierVide(app,date);
  }
  await app.getByRole('button',{name:'Annuler'}).click();
  await nouvelleOperation(app);
  await verifierVide(app);
});

test('le rappel disparaît quand on ferme puis rouvre la fenêtre',async({app})=>{
  await nouvelleOperation(app);
  await expect(app.locator('#tx-modal-ok')).toBeHidden();
  await app.fill('#modal-tx-desc','TEST QA Pain');
  await app.fill('#modal-tx-amount','4.2');
  await app.click(NOUVELLE);
  await expect(app.locator('#tx-modal-ok')).toBeVisible();
  await app.getByRole('button',{name:'Annuler'}).click();
  await nouvelleOperation(app);
  await expect(app.locator('#tx-modal-ok')).toBeHidden();
});

test('saisie incomplète ou erreur de la base : message, rien n\'est vidé ni enregistré',async({app,base,journal})=>{
  await nouvelleOperation(app);
  await app.fill('#modal-tx-desc','TEST QA Incomplet');
  await app.click(NOUVELLE);
  await expect(app.locator('#tx-modal-error')).toBeVisible();
  await expect(app.locator('#modal-tx-desc')).toHaveValue('TEST QA Incomplet');
  expect(base.ecritures).toHaveLength(0);

  journal.attendre(/saveTx/);
  journal.attendre(/status of 400/);
  base.forcerErreur('23514');
  await app.fill('#modal-tx-amount','10');
  await app.click(NOUVELLE);
  await expect(app.locator('#tx-modal-error')).toContainText('23514');
  await expect(app.locator('#tx-modal-ok')).toBeHidden();
  await expect(app.locator('#modal-tx-desc')).toHaveValue('TEST QA Incomplet');
  await expect(app.locator('#modal-tx-amount')).toHaveValue('10');
  await expect(app.locator(NOUVELLE)).toBeEnabled();
  await expect(app.locator('#tx-modal-save')).toBeEnabled();
});

test('deux clics immédiats : une seule opération enregistrée',async({app,base})=>{
  await nouvelleOperation(app);
  await app.fill('#modal-tx-desc','TEST QA Doublon');
  await app.fill('#modal-tx-amount','3');
  const inactifs=await app.evaluate(()=>{
    const b=document.getElementById('tx-modal-save-new'),s=document.getElementById('tx-modal-save');
    b.click();const etat=[b.disabled,s.disabled];b.click();s.click();return etat;
  });
  expect(inactifs).toEqual([true,true]);
  await verifierVide(app);
  expect(base.ecritures).toHaveLength(1);
});

test('absent en modification, présent en duplication',async({app})=>{
  await app.locator('.tx-item',{hasText:'TEST QA Boulangerie'}).click();
  await expect(app.locator('#modal-tx-desc')).toBeFocused();
  await expect(app.locator(NOUVELLE)).toHaveCount(0);
  await app.click('#tx-modal-delete');
  await app.locator('#tx-modal-footer').getByRole('button',{name:'Annuler'}).click();
  await expect(app.locator(NOUVELLE)).toHaveCount(0);
  await app.click('#tx-modal-dup');
  await expect(app.locator(NOUVELLE)).toBeVisible();
});

test('boutons visibles sans défilement horizontal, couleur selon le type',async({app})=>{
  await nouvelleOperation(app);
  await expect(app.locator(NOUVELLE)).toHaveCSS('color','rgb(240, 82, 82)');
  await app.click('#btn-type-in');
  await expect(app.locator(NOUVELLE)).toHaveCSS('color','rgb(34, 201, 122)');
  for(const sel of [NOUVELLE,'#tx-modal-save']) await expect(app.locator(sel)).toBeInViewport({ratio:1});
  const debord=await app.evaluate(()=>{
    const m=document.querySelector('#tx-modal .modal'),f=document.getElementById('tx-modal-footer');
    return [document.documentElement.scrollWidth-document.documentElement.clientWidth,m.scrollWidth-m.clientWidth,f.scrollWidth-f.clientWidth];
  });
  for(const d of debord) expect(d).toBeLessThanOrEqual(0);
});
