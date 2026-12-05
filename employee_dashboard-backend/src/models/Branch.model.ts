import { Model, DataTypes, Sequelize, Optional } from 'sequelize';

export interface BranchAttributes {
  id: number;
  branch_code: string;
  name: string;
  office_location: string;
  city: string;
  state: string;
  country: string;
  timezone: string;
  is_default: boolean;
  status: 'Active' | 'Inactive';
  created_by_user_id?: number | null;
  createdAt?: Date;
  updatedAt?: Date;
}

export type BranchCreationAttributes = Optional<
  BranchAttributes,
  'id' | 'country' | 'timezone' | 'is_default' | 'status' | 'created_by_user_id'
>;

export class Branch
  extends Model<BranchAttributes, BranchCreationAttributes>
  implements BranchAttributes
{
  public id!: number;
  public branch_code!: string;
  public name!: string;
  public office_location!: string;
  public city!: string;
  public state!: string;
  public country!: string;
  public timezone!: string;
  public is_default!: boolean;
  public status!: 'Active' | 'Inactive';
  public created_by_user_id?: number | null;
  public readonly createdAt!: Date;
  public readonly updatedAt!: Date;

  public static initModel(sequelize: Sequelize): typeof Branch {
    Branch.init(
      {
        id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
        branch_code: { type: DataTypes.STRING(30), allowNull: false, unique: true },
        name: { type: DataTypes.STRING(150), allowNull: false, unique: true },
        office_location: { type: DataTypes.STRING(200), allowNull: false },
        city: { type: DataTypes.STRING(100), allowNull: false },
        state: { type: DataTypes.STRING(100), allowNull: false },
        country: { type: DataTypes.STRING(100), allowNull: false, defaultValue: 'India' },
        timezone: { type: DataTypes.STRING(64), allowNull: false, defaultValue: 'Asia/Kolkata' },
        is_default: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
        status: {
          type: DataTypes.ENUM('Active', 'Inactive'),
          allowNull: false,
          defaultValue: 'Active',
        },
        created_by_user_id: { type: DataTypes.INTEGER, allowNull: true },
      },
      { sequelize, tableName: 'branches', timestamps: true }
    );
    return Branch;
  }
}

export default Branch;
