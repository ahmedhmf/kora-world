import { ChangeDetectorRef, Component, inject, OnInit, signal } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { forkJoin } from 'rxjs';
import { ProductsStore } from '../../store/products.store';
import { SuppliersStore } from '../../store/suppliers.store';
import { ApiService } from '../../core/services/api.service';
import { ProductGroupMembership } from '../../core/models/commerce-groups.model';
import { Product, CreateProductDto, ProductCategory } from '../../core/models/product.model';


import { FileUploadComponent } from '../../shared/components/file-upload.component';
import { DropdownOptionsService } from '../../core/services/dropdown-options.service';
import { AuthService } from '../../core/services/auth.service';
import { CommercePricingComponent } from './commerce-pricing.component';
import { canManageCommercePricing } from '../../core/models/commerce-pricing.model';

@Component({
  selector: 'app-product-form',
  standalone: true,
  imports: [FormsModule, RouterLink, FileUploadComponent, CommercePricingComponent],
  templateUrl: './product-form.component.html',
})
export class ProductFormComponent implements OnInit {
  readonly authService = inject(AuthService);
  readonly canManageCommercePricing = canManageCommercePricing;
  readonly pricingProduct = signal<{ id: number; isActive: boolean } | null>(null);
  readonly pricingSourceId = signal<number | null>(null);
  private constructionBase: Record<string, any> = {};
  readonly store = inject(ProductsStore);
  readonly suppliersStore = inject(SuppliersStore);
  private readonly api = inject(ApiService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly dropdownService = inject(DropdownOptionsService);

  readonly currencies = signal<string[]>([]);
  readonly backings = signal<string[]>([]);
  readonly bladders = signal<string[]>([]);
  readonly coverMaterials = signal<string[]>([]);
  readonly bondings = signal<string[]>([]);
  readonly pricepoints = signal<string[]>([]);

  readonly variantMode = signal(false);
  readonly variantSource = signal<Product | null>(null);
  readonly variantMembership = signal<ProductGroupMembership | null>(null);
  readonly variantLoading = signal(false);
  readonly variantSaving = signal(false);
  readonly variantError = signal('');
  variantGroupName = '';
  sourceColor = '';
  variantColor = '';

  readonly isEdit = signal(false);
  private editId = signal<number | null>(null);
  readonly fromSampleName = signal<string | null>(null);
  readonly articleNumberPreview = signal<string>('Select collection, year, & category');

  form = {
    supplierId: 0,
    articleNumber: '',
    name: '',
    category: undefined as ProductCategory | undefined,
    description: '',
    unitPrice: 0,
    landingPrice: undefined as number | undefined,
    onePcPrice: undefined as number | undefined,
    bulkPrice: undefined as number | undefined,
    currency: '',
    moq: undefined as number | undefined,
    weightKg: undefined as number | undefined,
    techPackPath: '',
    techPackName: '',
    imagePath: '',
    imageName: '',
    images: [] as { path: string; name: string }[],
    graphicLogoPath: '',
    graphicLogoName: '',
    graphicPatternPath: '',
    graphicPatternName: '',
    collection: '',
    year: new Date().getFullYear(),
    pricepoint: '',
    size: '' as string,
  };

  ballConstruction = {
    backing: '',
    bladder: '',
    coverMaterial: '',
    cuttingDiePanels: null as number | null,
    numberOfColors: null as number | null,
    bonding: '',
    debossing: false,
    finishes: false,
    carcass: '',
    circumference: '',
    weight: '',
    pressure: '',
    rebound: '',
    waterAbsorption: '',
    shapeSizeRetention: '',
  };

  graphicPoints = {
    colorCallouts: { path: '', name: '', notes: '' },
    logoPlacement: { path: '', name: '', notes: '' },
    printMethod: { path: '', name: '', notes: '' },
    printColors: { path: '', name: '', notes: '' },
    logoVector: { path: '', name: '', notes: '' },
    labelBadge: { path: '', name: '', notes: '' },
    ballColor: { path: '', name: '', notes: '' },
    patternLayout: { path: '', name: '', notes: '' },
  };

  packagingSpecs = {
    individualPackaging: '',
    inflationState: '',
    boxDimensions: '',
    unitsPerCarton: null as number | null,
    koraBrandingOnBox: false,
    koraBrandingArtwork: { path: '', name: '' },
    barcodeEan: '',
    barcodeEanFile: { path: '', name: '' },
  };

  qualitySpecs = {
    preProductionSamples: '',
    aqlInspectionLevel: '',
    rejectionCriteria: '',
    referenceStandard: '',
    thirdPartyTestingLab: '',
  };

  get availableSizes(): string[] {
    if (this.form.category === 'football') return ['Mini', '3', '4', '5'];
    if (this.form.category === 'handball') return ['0', '1', '2', '3'];
    return [];
  }

  onCategoryChange(): void {
    this.form.size = '';
    this.updateArticleNumberPreview();
  }

  onSizeChange(): void {
    if (this.form.category === 'football' && this.form.size) {
      if (!this.variantMode()) {
        this.ballConstruction.pressure = '0.6–1.1 bar (8.7–15.9 psi)';
        this.ballConstruction.rebound = '120–165 cm (dropped from 200 cm height)';
        this.ballConstruction.waterAbsorption = '≤ 10% weight increase';
        this.ballConstruction.shapeSizeRetention = 'Circumference change ≤ 1.5% after 2,000 cycles; Roundness max dev ≤ 1.5%';
      }

      if (this.form.size === '3') {
        this.ballConstruction.circumference = '58–60 cm';
        this.ballConstruction.weight = '300–320 g';
      } else if (this.form.size === '4') {
        this.ballConstruction.circumference = '63–66 cm';
        this.ballConstruction.weight = '350–390 g';
      } else if (this.form.size === '5') {
        this.ballConstruction.circumference = '68–70 cm';
        this.ballConstruction.weight = '410–450 g';
      }
    } else if (this.form.category === 'handball' && this.form.size) {
      if (!this.variantMode()) {
        this.ballConstruction.pressure = '0.3–0.9 bar';
        this.ballConstruction.rebound = '135–145 cm (dropped from 200 cm height)';
        this.ballConstruction.waterAbsorption = 'No significant moisture absorption (surface must remain grippy)';
        this.ballConstruction.shapeSizeRetention = 'Retains round shape under play conditions';
      }

      if (this.form.size === '0') {
        this.ballConstruction.circumference = '47–49 cm';
        this.ballConstruction.weight = '250–290 g';
      } else if (this.form.size === '1') {
        this.ballConstruction.circumference = '50–52 cm';
        this.ballConstruction.weight = '290–330 g';
      } else if (this.form.size === '2') {
        this.ballConstruction.circumference = '54–56 cm';
        this.ballConstruction.weight = '325–375 g';
      } else if (this.form.size === '3') {
        this.ballConstruction.circumference = '58–60 cm';
        this.ballConstruction.weight = '425–475 g';
      }
    }
  }

  loadConstruction(construction?: Record<string, any>): void {
    if (!construction) return;
    // Keep unexposed historical specification fields as well as editable fields.
    construction = structuredClone(construction);
    this.constructionBase = structuredClone(construction);
    this.ballConstruction = {
      backing: String(construction['Backing'] || ''),
      bladder: String(construction['Bladder'] || ''),
      coverMaterial: String(construction['Cover Material'] || ''),
      cuttingDiePanels: construction['Cutting Die / Panels'] ? parseFloat(String(construction['Cutting Die / Panels'])) : null,
      numberOfColors: construction['Number of Colors'] ? parseInt(String(construction['Number of Colors']), 10) : null,
      bonding: String(construction['Bonding'] || ''),
      debossing: construction['Debossing'] === 'Yes',
      finishes: construction['Finishes'] === 'Yes',
      carcass: String(construction['Carcass'] || ''),
      circumference: String(construction['Circumference'] || ''),
      weight: String(construction['Weight'] || ''),
      pressure: String(construction['Pressure'] || ''),
      rebound: String(construction['Rebound'] || ''),
      waterAbsorption: String(construction['Water absorption'] || construction['Water Absorption'] || ''),
      shapeSizeRetention: String(construction['Shape/size retention'] || construction['Shape/Size Retention'] || ''),
    };

    const g = construction['GraphicPoints'] || {};
    this.graphicPoints = {
      colorCallouts: g['colorCallouts'] || { path: '', name: '', notes: '' },
      logoPlacement: g['logoPlacement'] || { path: '', name: '', notes: '' },
      printMethod: g['printMethod'] || { path: '', name: '', notes: '' },
      printColors: g['printColors'] || { path: '', name: '', notes: '' },
      logoVector: g['logoVector'] || { path: '', name: '', notes: '' },
      labelBadge: g['labelBadge'] || { path: '', name: '', notes: '' },
      ballColor: g['ballColor'] || { path: '', name: '', notes: '' },
      patternLayout: g['patternLayout'] || { path: '', name: '', notes: '' },
    };

    const p = construction['PackagingSpecs'] || {};
    this.packagingSpecs = {
      individualPackaging: String(p['individualPackaging'] || ''),
      inflationState: String(p['inflationState'] || ''),
      boxDimensions: String(p['boxDimensions'] || ''),
      unitsPerCarton: p['unitsPerCarton'] !== undefined && p['unitsPerCarton'] !== null ? Number(p['unitsPerCarton']) : null,
      koraBrandingOnBox: p['koraBrandingOnBox'] === true || p['koraBrandingOnBox'] === 'Yes',
      koraBrandingArtwork: p['koraBrandingArtwork'] || { path: '', name: '' },
      barcodeEan: String(p['barcodeEan'] || ''),
      barcodeEanFile: p['barcodeEanFile'] || { path: '', name: '' },
    };

    const q = construction['QualitySpecs'] || {};
    this.qualitySpecs = {
      preProductionSamples: String(q['preProductionSamples'] || ''),
      aqlInspectionLevel: String(q['aqlInspectionLevel'] || ''),
      rejectionCriteria: String(q['rejectionCriteria'] || ''),
      referenceStandard: String(q['referenceStandard'] || ''),
      thirdPartyTestingLab: String(q['thirdPartyTestingLab'] || ''),
    };
  }

  serializeConstruction(): Record<string, any> | null {
    const obj: Record<string, any> = structuredClone(this.constructionBase);
    // Editable keys must be rebuilt so deliberately cleared values stay cleared.
    for (const key of ['Backing', 'Bladder', 'Cover Material', 'Cutting Die / Panels',
      'Number of Colors', 'Bonding', 'Debossing', 'Finishes', 'Carcass',
      'Circumference', 'Weight', 'Pressure', 'Rebound', 'Water absorption',
      'Water Absorption', 'Shape/size retention', 'Shape/Size Retention']) delete obj[key];
    if (this.ballConstruction.backing) obj['Backing'] = this.ballConstruction.backing;
    if (this.ballConstruction.bladder) obj['Bladder'] = this.ballConstruction.bladder;
    if (this.ballConstruction.coverMaterial) obj['Cover Material'] = this.ballConstruction.coverMaterial;
    if (this.ballConstruction.cuttingDiePanels !== null) obj['Cutting Die / Panels'] = this.ballConstruction.cuttingDiePanels;
    if (this.ballConstruction.numberOfColors !== null) obj['Number of Colors'] = this.ballConstruction.numberOfColors;
    if (this.ballConstruction.bonding) obj['Bonding'] = this.ballConstruction.bonding;
    obj['Debossing'] = this.ballConstruction.debossing ? 'Yes' : 'No';
    obj['Finishes'] = this.ballConstruction.finishes ? 'Yes' : 'No';
    if (this.ballConstruction.carcass) obj['Carcass'] = this.ballConstruction.carcass;
    if (this.ballConstruction.circumference) obj['Circumference'] = this.ballConstruction.circumference;
    if (this.ballConstruction.weight) obj['Weight'] = this.ballConstruction.weight;
    if (this.ballConstruction.pressure) obj['Pressure'] = this.ballConstruction.pressure;
    if (this.ballConstruction.rebound) obj['Rebound'] = this.ballConstruction.rebound;
    if (this.ballConstruction.waterAbsorption) obj['Water absorption'] = this.ballConstruction.waterAbsorption;
    if (this.ballConstruction.shapeSizeRetention) obj['Shape/size retention'] = this.ballConstruction.shapeSizeRetention;
    
    const packaging = { ...(obj['PackagingSpecs'] || {}) };
    delete packaging.barcodeEan;
    delete packaging.barcodeEanFile;
    if (this.packagingSpecs.barcodeEan) packaging.barcodeEan = this.packagingSpecs.barcodeEan;
    if (this.packagingSpecs.barcodeEanFile?.path) packaging.barcodeEanFile = this.packagingSpecs.barcodeEanFile;
    if (Object.keys(packaging).length) obj['PackagingSpecs'] = packaging;
    else delete obj['PackagingSpecs'];
    return Object.keys(obj).length > 0 ? obj : null;
  }

  ngOnInit(): void {
    this.route.queryParams.subscribe((params) => {
      if (params['fromSample']) {
        this.fromSampleName.set(params['fromSample']);
      }
    });

    this.route.params.subscribe((params) => {
      this.pricingProduct.set(null);
      this.pricingSourceId.set(null);
      this.constructionBase = {};
      this.variantSource.set(null);
      this.variantMembership.set(null);
      this.variantError.set('');
      this.variantMode.set(!params['id'] && this.route.snapshot.queryParamMap.has('variantOf'));
      this.variantLoading.set(this.variantMode());
      if (params['id']) {
        this.isEdit.set(true);
        this.editId.set(+params['id']);
        const priceSource = Number(this.route.snapshot.queryParamMap.get('copyPricesFrom'));
        if (Number.isSafeInteger(priceSource) && priceSource > 0 && priceSource !== this.editId()) {
          this.pricingSourceId.set(priceSource);
        }
        forkJoin({
          suppliers: this.api.getSuppliers(),
          product: this.api.getProduct(+params['id']),
          options: this.dropdownService.getOptions()
        }).subscribe({
          next: ({ suppliers, product, options }) => {
            this.suppliersStore.setSuppliers(suppliers);
            const filterVals = (cat: string) => options.filter(o => o.category === cat).map(o => o.value);
            this.currencies.set(filterVals('currency'));
            this.backings.set(filterVals('backing'));
            this.bladders.set(filterVals('bladder'));
            this.coverMaterials.set(filterVals('coverMaterial'));
            this.bondings.set(filterVals('bonding'));
            this.pricepoints.set(filterVals('pricepoint'));

            if (product && this.editId() === product.id) {
              this.pricingProduct.set({ id: product.id, isActive: product.isActive });
              this.form = {
                supplierId: product.supplierId,
                articleNumber: product.articleNumber,
                name: product.name,
                category: product.category,
                description: product.description || '',
                unitPrice: product.unitPrice,
                landingPrice: product.landingPrice,
                onePcPrice: product.onePcPrice,
                bulkPrice: product.bulkPrice,
                currency: product.currency || '',
                moq: product.moq,
                weightKg: product.weightKg,
                techPackPath: product.techPackPath || '',
                techPackName: product.techPackName || '',
                imagePath: product.imagePath || '',
                imageName: product.imageName || '',
                images: product.images && Array.isArray(product.images) && product.images.length > 0
                  ? product.images
                  : (product.imagePath ? [{ path: product.imagePath, name: product.imageName || 'Product Photo' }] : []),
                graphicLogoPath: product.graphicLogoPath || '',
                graphicLogoName: product.graphicLogoName || '',
                graphicPatternPath: product.graphicPatternPath || '',
                graphicPatternName: product.graphicPatternName || '',
                collection: product.collection || '',
                year: product.year || new Date().getFullYear(),
                pricepoint: product.pricepoint || '',
                size: product.size || '',
              };
              this.loadConstruction(product.construction);
              this.cdr.detectChanges();
            }
          },
          error: (err) => console.error('ProductForm: error loading edit product:', err)
        });
      } else {
        this.isEdit.set(false);
        this.editId.set(null);
        this.form = {
          supplierId: 0,
          articleNumber: '',
          name: '',
          category: undefined,
          description: '',
          unitPrice: 0,
          landingPrice: undefined,
          onePcPrice: undefined,
          bulkPrice: undefined,
          currency: '',
          moq: undefined,
          weightKg: undefined,
          techPackPath: '',
          techPackName: '',
          imagePath: '',
          imageName: '',
          images: [],
          graphicLogoPath: '',
          graphicLogoName: '',
          graphicPatternPath: '',
          graphicPatternName: '',
          collection: '',
          year: new Date().getFullYear(),
          pricepoint: '',
          size: '',
        };
        this.articleNumberPreview.set('Pending required fields...');
        this.ballConstruction = {
          backing: '',
          bladder: '',
          coverMaterial: '',
          cuttingDiePanels: null,
          numberOfColors: null,
          bonding: '',
          debossing: false,
          finishes: false,
          carcass: '',
          circumference: '',
          weight: '',
          pressure: '',
          rebound: '',
          waterAbsorption: '',
          shapeSizeRetention: '',
        };
        this.graphicPoints = {
          colorCallouts: { path: '', name: '', notes: '' },
          logoPlacement: { path: '', name: '', notes: '' },
          printMethod: { path: '', name: '', notes: '' },
          printColors: { path: '', name: '', notes: '' },
          logoVector: { path: '', name: '', notes: '' },
          labelBadge: { path: '', name: '', notes: '' },
          ballColor: { path: '', name: '', notes: '' },
          patternLayout: { path: '', name: '', notes: '' },
        };
        this.packagingSpecs = {
          individualPackaging: '',
          inflationState: '',
          boxDimensions: '',
          unitsPerCarton: null,
          koraBrandingOnBox: false,
          koraBrandingArtwork: { path: '', name: '' },
          barcodeEan: '',
          barcodeEanFile: { path: '', name: '' },
        };
        this.qualitySpecs = {
          preProductionSamples: '',
          aqlInspectionLevel: '',
          rejectionCriteria: '',
          referenceStandard: '',
          thirdPartyTestingLab: '',
        };

        forkJoin({
          suppliers: this.api.getSuppliers(),
          options: this.dropdownService.getOptions()
        }).subscribe({
          next: ({ suppliers, options }) => {
            this.suppliersStore.setSuppliers(suppliers);
            const filterVals = (cat: string) => options.filter(o => o.category === cat).map(o => o.value);
            this.currencies.set(filterVals('currency'));
            this.backings.set(filterVals('backing'));
            this.bladders.set(filterVals('bladder'));
            this.coverMaterials.set(filterVals('coverMaterial'));
            this.bondings.set(filterVals('bonding'));
            this.pricepoints.set(filterVals('pricepoint'));

            const fromSampleId = this.route.snapshot.queryParamMap.get('fromSampleId');
            const copyFromId = this.route.snapshot.queryParamMap.get('copyFrom');
            if (this.variantMode()) {
              this.loadVariantSource();
            } else if (fromSampleId) {
              this.api.getSample(+fromSampleId).subscribe((sample) => {
                this.fromSampleName.set(sample.name);
                this.form = {
                  ...this.form,
                  supplierId: sample.supplierId,
                  name: sample.name,
                  category: sample.category,
                  techPackPath: sample.techPackPath || '',
                  techPackName: sample.techPackName || '',
                  imagePath: '',
                  imageName: '',
                  collection: sample.collection || '',
                  year: sample.year || new Date().getFullYear(),
                  pricepoint: '',
                  size: '',
                };
                this.updateArticleNumberPreview();
                this.loadConstruction(sample.construction);
                this.cdr.detectChanges();
              });
            } else if (copyFromId) {
              this.api.getProduct(+copyFromId).subscribe((product) => {
                this.form = {
                  ...this.form,
                  supplierId: product.supplierId,
                  name: `${product.name} (Copy)`,
                  category: product.category,
                  description: product.description || '',
                  unitPrice: product.unitPrice,
                  landingPrice: product.landingPrice,
                  onePcPrice: product.onePcPrice,
                  bulkPrice: product.bulkPrice,
                  currency: product.currency || '',
                  moq: product.moq,
                  weightKg: product.weightKg,
                  techPackPath: product.techPackPath || '',
                  techPackName: product.techPackName || '',
                  imagePath: product.imagePath || '',
                  imageName: product.imageName || '',
                  images: product.images && Array.isArray(product.images) && product.images.length > 0
                    ? product.images
                    : (product.imagePath ? [{ path: product.imagePath, name: product.imageName || 'Product Photo' }] : []),
                  graphicLogoPath: product.graphicLogoPath || '',
                  graphicLogoName: product.graphicLogoName || '',
                  graphicPatternPath: product.graphicPatternPath || '',
                  graphicPatternName: product.graphicPatternName || '',
                  collection: product.collection || '',
                  year: product.year || new Date().getFullYear(),
                  pricepoint: product.pricepoint || '',
                  size: product.size || '',
                };
                this.updateArticleNumberPreview();
                this.loadConstruction(product.construction);
                this.cdr.detectChanges();
              });
            } else {
              this.cdr.detectChanges();
            }
          },
          error: (err) => {
            if (this.variantMode()) { this.variantLoading.set(false); this.variantError.set('Could not load suppliers or product options. Please reload.'); }
            else console.error('ProductForm: error loading suppliers:', err);
          }
        });
      }
    });
  }

  private loadVariantSource(): void {
    const sourceId = Number(this.route.snapshot.queryParamMap.get('variantOf'));
    if (!Number.isSafeInteger(sourceId) || sourceId < 1 || !canManageCommercePricing(this.authService.currentUser()?.role)) {
      this.variantLoading.set(false);
      this.variantError.set('Invalid source product or insufficient permissions.');
      return;
    }
    forkJoin({ product: this.api.getProduct(sourceId), membership: this.api.getProductGroupMembership(sourceId) }).subscribe({
      next: ({product, membership}) => {
        if (!product.isActive || !product.category) {
          this.variantError.set('Select an active source product with a category.');
          this.variantLoading.set(false);
          return;
        }
        // Copy the selected SKU's editable information, not its identity or inventory.
        // Clone image references so removing them from this draft never changes the source.
        this.form = {
          ...this.form,
          supplierId: product.supplierId,
          name: product.name,
          category: product.category,
          description: product.description || '',
          unitPrice: Number(product.unitPrice),
          landingPrice: product.landingPrice == null ? undefined : Number(product.landingPrice),
          currency: product.currency || '',
          moq: product.moq,
          weightKg: product.weightKg == null ? undefined : Number(product.weightKg),
          techPackPath: product.techPackPath || '',
          techPackName: product.techPackName || '',
          imagePath: product.imagePath || '',
          imageName: product.imageName || '',
          images: product.images?.length
            ? structuredClone(product.images)
            : product.imagePath ? [{ path: product.imagePath, name: product.imageName || 'Product Photo' }] : [],
          graphicLogoPath: product.graphicLogoPath || '',
          graphicLogoName: product.graphicLogoName || '',
          graphicPatternPath: product.graphicPatternPath || '',
          graphicPatternName: product.graphicPatternName || '',
          collection: product.collection || '',
          year: product.year || new Date().getFullYear(),
          pricepoint: product.pricepoint || '',
          size: product.size || '',
        };
        this.syncMainImage();
        this.loadConstruction(product.construction);
        // Barcode identifies an individual SKU, so require a new barcode if applicable.
        this.packagingSpecs.barcodeEan = '';
        this.packagingSpecs.barcodeEanFile = { path: '', name: '' };
        this.variantGroupName = membership?.groupName || product.name;
        this.sourceColor = '';
        this.variantColor = membership?.colorLabel || '';
        this.variantMembership.set(membership);
        this.variantSource.set(product);
        this.variantLoading.set(false);
        this.updateArticleNumberPreview();
        this.cdr.detectChanges();
      },
      error: () => { this.variantError.set('Could not load the source SKU and its product family. Please reload.'); this.variantLoading.set(false); },
    });
  }

  submit(): void {
    if (this.variantSaving()) return;
    if (this.variantMode()) {
      if (!this.variantSource() || this.variantLoading()) return;
      if (!this.form.size.trim() && !this.variantColor.trim()) {
        this.variantError.set('Enter at least a size or color for the new variant.');
        return;
      }
      if (!this.variantMembership() && !this.variantGroupName.trim()) {
        this.variantError.set('Enter a name for the new product family.');
        return;
      }
      if (!(Number(this.form.unitPrice) > 0)) {
        this.variantError.set('Enter the supplier unit price for this variant.');
        return;
      }
    }
    if (!this.form.name || !this.form.supplierId) return;
    if (!this.isEdit() && (!this.form.collection || !this.form.year || !this.form.category)) return;

    const dto = Object.fromEntries(
      Object.entries(this.form).filter(([_, v]) => v !== '' && v !== null && v !== undefined && v !== 0)
    ) as unknown as CreateProductDto;

    // supplierId must always be included
    dto.supplierId = this.form.supplierId;

    // Explicitly map numeric prices to bypass the "v !== 0" filter
    dto.unitPrice = this.form.unitPrice;
    if (this.form.landingPrice !== undefined && this.form.landingPrice !== null) {
      dto.landingPrice = this.form.landingPrice;
    }
    if (this.form.onePcPrice !== undefined && this.form.onePcPrice !== null) {
      dto.onePcPrice = this.form.onePcPrice;
    }
    if (this.form.bulkPrice !== undefined && this.form.bulkPrice !== null) {
      dto.bulkPrice = this.form.bulkPrice;
    }

    // Explicitly allow empty/null values for paths and names to allow removing them
    dto.techPackPath = this.form.techPackPath || null as any;
    dto.techPackName = this.form.techPackName || null as any;
    dto.imagePath = this.form.imagePath || null as any;
    dto.imageName = this.form.imageName || null as any;
    dto.images = this.form.images.length > 0 ? this.form.images : null as any;
    dto.graphicLogoPath = this.form.graphicLogoPath || null as any;
    dto.graphicLogoName = this.form.graphicLogoName || null as any;
    dto.graphicPatternPath = this.form.graphicPatternPath || null as any;
    dto.graphicPatternName = this.form.graphicPatternName || null as any;

    if (this.form.collection) dto.collection = this.form.collection;
    if (this.form.year) dto.year = this.form.year;

    // If category is not a ball, clear pricepoint
    if (this.form.category !== 'football' && this.form.category !== 'handball') {
      this.form.pricepoint = '';
    }
    dto.pricepoint = this.form.pricepoint || null as any;
    dto.size = this.form.size || null as any;

    // Serialize construction if category is football or handball
    if (this.form.category === 'football' || this.form.category === 'handball') {
      dto.construction = this.serializeConstruction() as any;
    } else {
      dto.construction = null as any;
    }

    if (this.variantMode()) {
      const source = this.variantSource()!;
      const membership = this.variantMembership();
      delete dto.onePcPrice;
      delete dto.bulkPrice;
      this.variantSaving.set(true);
      this.variantError.set('');
      this.api.createProductVariant(source.id, {
        expectedGroupId: membership?.groupId ?? null,
        ...(membership ? {} : { groupName: this.variantGroupName.trim(), sourceColorLabel: this.sourceColor.trim() }),
        sizeLabel: this.form.size.trim(),
        colorLabel: this.variantColor.trim(),
        product: dto,
      }).subscribe({
        next: product => {
          this.variantSaving.set(false);
          // Open the new SKU's pricing editor only after atomic creation succeeds.
          this.router.navigate(['/products', product.id, 'edit'], { queryParams: { copyPricesFrom: source.id } });
        },
        error: err => {
          this.variantSaving.set(false);
          const message = err?.error?.message;
          this.variantError.set(Array.isArray(message) ? message.join(' ') : typeof message === 'string' ? message : 'Could not create variant. Please check the details and retry.');
        },
      });
      return;
    }

    if (this.isEdit() && this.editId()) {
      this.store.updateProduct({ id: this.editId()!, dto });
    } else {
      this.store.createProduct(dto);
    }

    this.router.navigate(['/products']);
  }

  updateArticleNumberPreview(): void {
    const col = this.form.collection;
    const yr = this.form.year;
    const cat = this.form.category;

    if (!col || !yr || !cat) {
      this.articleNumberPreview.set('Pending required fields...');
      return;
    }

    const yearStr = String(yr).slice(-2);
    let catCode = 'OTH';
    if (cat === 'football') catCode = 'FB';
    else if (cat === 'handball') catCode = 'HB';
    else if (cat === 'lifestyle') catCode = 'APP';

    this.api.getProductNextCounter(col, yr, cat).subscribe({
      next: (res) => {
        const counterStr = String(res.counter).padStart(4, '0');
        this.articleNumberPreview.set(`${col}${yearStr}${counterStr}${catCode}`);
      },
      error: () => {
        this.articleNumberPreview.set(`${col}${yearStr}??${catCode}`);
      }
    });
  }

  onTechPackUploaded(file: { path: string; name: string }): void {
    this.form.techPackPath = file.path;
    this.form.techPackName = file.name;
    this.cdr.detectChanges();
  }

  onTechPackRemoved(): void {
    this.form.techPackPath = '';
    this.form.techPackName = '';
    this.cdr.detectChanges();
  }

  onProductPhotoUploaded(file: { path: string; name: string }): void {
    if (this.form.images.length < 5) {
      this.form.images.push({ path: file.path, name: file.name });
      this.syncMainImage();
    }
    this.cdr.detectChanges();
  }

  removeProductPhoto(index: number): void {
    this.form.images.splice(index, 1);
    this.syncMainImage();
    this.cdr.detectChanges();
  }

  syncMainImage(): void {
    if (this.form.images.length > 0) {
      this.form.imagePath = this.form.images[0].path;
      this.form.imageName = this.form.images[0].name;
    } else {
      this.form.imagePath = '';
      this.form.imageName = '';
    }
  }

  onBarcodeFileUploaded(file: { path: string; name: string }): void {
    this.packagingSpecs.barcodeEanFile.path = file.path;
    this.packagingSpecs.barcodeEanFile.name = file.name;
    this.cdr.detectChanges();
  }

  onBarcodeFileRemoved(): void {
    this.packagingSpecs.barcodeEanFile.path = '';
    this.packagingSpecs.barcodeEanFile.name = '';
    this.cdr.detectChanges();
  }

  getPublicUrl(path: string): string {
    return this.api.getPublicImageUrl(path);
  }
}
